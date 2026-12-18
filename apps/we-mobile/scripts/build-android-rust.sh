#!/usr/bin/env bash
# Builds the Rust half of the DeviceKey plugin (ad4m's `ad4m-phone-custody`, through the thin
# `apps/we-mobile/rust` crate) for Android and writes its Kotlin bindings.
#
#   1. cargo-ndk builds the library for arm64-v8a (phones) and x86_64 (the emulator) into
#      android/app/src/main/jniLibs/<abi>/libwe_phone_library.so (a cdylib that re-exports the
#      crate: see rust/Cargo.toml for why it is not `libad4m_phone_custody.so`).
#   2. uniffi-bindgen, built from the same crate so the versions agree, reads a host build of the
#      library and writes the Kotlin bindings to android/app/src/main/java/uniffi/.
#   3. The host build itself is copied to android/app/build/host-lib/, where the JVM unit tests
#      (android/app/src/test) load it, so they run the same Rust the phone does. The origin vectors
#      the crate's own tests read (its `tests/origin_vectors.json`) are copied beside it.
#
# The crate comes from the ad4m commit WE pins (`apps/we-mobile/rust/Cargo.toml`; `pnpm bump:ad4m`
# moves it). For a local ad4m checkout, set AD4M_CHECKOUT=<path>: cargo then takes the crate and
# every ad4m crate it needs from there.
#
# Outputs are build products, ignored by git. Run it before `./gradlew assembleDebug`.
# Needs: rustup, cargo-ndk, and ANDROID_NDK_HOME (or ANDROID_HOME with an NDK in it).
# Set ANDROID_ABIS to build fewer than both ABIs (e.g. `ANDROID_ABIS=x86_64`). CARGO_TARGET_DIR moves
# the build folder, as for any cargo build.
set -euo pipefail

app="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
crate="$app/rust"
jni="$app/android/app/src/main/jniLibs"
kotlin_out="$app/android/app/src/main/java"
host_lib="$app/android/app/build/host-lib"
target="${CARGO_TARGET_DIR:-$crate/target}"
# A relative one is from where the script was run; cargo below runs from the crate's folder.
case "$target" in
  /*) ;;
  *) target="$PWD/$target" ;;
esac
export CARGO_TARGET_DIR="$target"

cargo_args=()
if [ -n "${AD4M_CHECKOUT:-}" ]; then
  checkout="$(cd "$AD4M_CHECKOUT" && pwd)"
  # A cargo config file rather than `--config`: cargo-ndk runs `cargo metadata` itself, and only a
  # file reaches that call. Removed again on exit.
  mkdir -p "$crate/.cargo"
  cat >"$crate/.cargo/config.toml" <<EOF
[patch."https://github.com/coasys/ad4m"]
ad4m-phone-custody = { path = "$checkout/ad4m-phone-custody" }
EOF
  trap 'rm -rf "$crate/.cargo"' EXIT
else
  # The pinned commit's crate, built exactly as its lockfile here says.
  cargo_args+=(--locked)
fi

cd "$crate"
# The channel in rust-toolchain.toml; make sure it has the two Android targets.
rustup target add aarch64-linux-android x86_64-linux-android >/dev/null

abis=()
for abi in ${ANDROID_ABIS:-arm64-v8a x86_64}; do abis+=(-t "$abi"); done

# minSdk 30: link against the API 30 platform.
rm -rf "$jni"
cargo ndk --platform 30 "${abis[@]}" -o "$jni" build "${cargo_args[@]}" --release --lib
# cargo-ndk copies every cdylib the build made, and ad4m's crates are cdylibs too when taken from a
# checkout; the app loads only the one library.
find "$jni" -name '*.so' ! -name libwe_phone_library.so -delete

# The bindings are read from a host debug build of the same source: the release `.so` is stripped
# and LTO'd, which drops the metadata uniffi-bindgen reads. The interface is the same on every
# target, so the bindings are too.
cargo build "${cargo_args[@]}" --quiet --lib
case "$(uname -s)" in
  Darwin) lib_file="libwe_phone_library.dylib" ;;
  *) lib_file="libwe_phone_library.so" ;;
esac
rm -rf "$kotlin_out/uniffi"
cargo run "${cargo_args[@]}" --quiet --features bindgen --bin uniffi-bindgen -- generate \
  --library "$target/debug/$lib_file" \
  --language kotlin \
  --config "$crate/uniffi.toml" \
  --no-format \
  --out-dir "$kotlin_out"
mkdir -p "$host_lib"
cp "$target/debug/$lib_file" "$host_lib/"

# The origin vectors live with the crate's tests, in whichever ad4m checkout cargo took it from.
phone_manifest="$(cargo metadata "${cargo_args[@]}" --format-version 1 |
  node -e 'const m = JSON.parse(require("fs").readFileSync(0, "utf8")); process.stdout.write(m.packages.find((p) => p.name === "ad4m-phone-custody").manifest_path)')"
cp "$(dirname "$phone_manifest")/tests/origin_vectors.json" "$host_lib/origin_vectors.json"

echo "jniLibs:"
find "$jni" -name '*.so' -exec ls -l {} \;
echo "Kotlin bindings:"
find "$kotlin_out/uniffi" -name '*.kt'
