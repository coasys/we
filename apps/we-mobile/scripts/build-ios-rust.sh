#!/usr/bin/env bash
# Builds the Rust half of the DeviceKey plugin (ad4m's `ad4m-phone-custody`, through the thin
# `apps/we-mobile/rust` crate) for iOS and writes its Swift bindings.
#
#   1. cargo builds a static library for the phone (aarch64-apple-ios) and for the simulator
#      (aarch64-apple-ios-sim and x86_64-apple-ios, joined with `lipo`).
#   2. uniffi-bindgen, built from the same crate so the versions agree, reads a host build of the
#      library and writes the Swift bindings to ios/App/App/Generated/.
#   3. `xcodebuild -create-xcframework` packs the two libraries with the bindings' C header into
#      ios/App/Frameworks/WePhoneCustody.xcframework, which the Xcode project links.
#   4. The origin vectors the crate's own tests read (its `tests/origin_vectors.json`) are copied to
#      ios/App/AppTests/Generated/, where the XCTests read them.
#
# The crate comes from the ad4m commit WE pins (`apps/we-mobile/rust/Cargo.toml`; `pnpm bump:ad4m`
# moves it). To take it from somewhere else, pass cargo `--config` arguments, which reach every cargo
# call (ad4m's CI points the crate at its own tree this way):
#
#   build-ios-rust.sh --config 'patch."https://github.com/coasys/ad4m".ad4m-phone-custody.path="/abs/ad4m-phone-custody"'
#   build-ios-rust.sh --config /abs/path/to/patch.toml
#
# AD4M_CHECKOUT=<path> is short for the first form, as in build-android-rust.sh.
#
# Outputs are build products, ignored by git. Run it before `xcodebuild`. The libraries are read from
# the folder cargo builds into, wherever CARGO_TARGET_DIR, `--config` or a cargo config file put it.
# Needs: macOS with Xcode, rustup.
set -euo pipefail

app="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
crate="$app/rust"
xcframework="$app/ios/App/Frameworks/WePhoneCustody.xcframework"
swift_out="$app/ios/App/App/Generated"
test_out="$app/ios/App/AppTests/Generated"
lib=libwe_phone_library.a
targets=(aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios)

config=()
while [ $# -gt 0 ]; do
  case "$1" in
    --config)
      [ $# -ge 2 ] || { echo "--config needs a value" >&2; exit 2; }
      value="$2"
      shift 2
      ;;
    --config=*)
      value="${1#--config=}"
      shift
      ;;
    *)
      echo "usage: $0 [--config <KEY=VALUE | file.toml>]..." >&2
      exit 2
      ;;
  esac
  # A file is named from where the script was run; cargo runs in the crate.
  if [ -f "$value" ]; then value="$(cd "$(dirname "$value")" && pwd)/$(basename "$value")"; fi
  config+=(--config "$value")
done
if [ -n "${AD4M_CHECKOUT:-}" ]; then
  checkout="$(cd "$AD4M_CHECKOUT" && pwd)"
  config+=(--config "patch.\"https://github.com/coasys/ad4m\".ad4m-phone-custody.path=\"$checkout/ad4m-phone-custody\"")
fi

# The pinned commit's crate is built exactly as the lockfile here says; a patched one moves the lock.
if [ ${#config[@]} -eq 0 ]; then
  cargo_args=(--locked)
else
  cargo_args=("${config[@]}")
fi

if [ "$(uname -s)" != Darwin ]; then
  echo "build-ios-rust.sh needs macOS with Xcode (lipo, xcodebuild)" >&2
  exit 1
fi

# The app's own floor (IPHONEOS_DEPLOYMENT_TARGET in the Xcode project), for any C in the build.
export IPHONEOS_DEPLOYMENT_TARGET="${IPHONEOS_DEPLOYMENT_TARGET:-15.0}"

cd "$crate"
# The channel in rust-toolchain.toml; make sure it has the iOS targets.
rustup target add "${targets[@]}" >/dev/null

# `cargo rustc --crate-type`: the crate is a cdylib for Android and the JVM tests; iOS links a
# static library.
for target in "${targets[@]}"; do
  cargo rustc "${cargo_args[@]}" --release --lib --crate-type staticlib --target "$target"
done

# Where cargo put them, as it resolves it under the same arguments.
target_dir="$(cargo metadata "${cargo_args[@]}" --format-version 1 --no-deps |
  node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0, "utf8")).target_directory)')"

work="$target_dir/ios-package"
rm -rf "$work"
mkdir -p "$work/headers" "$work/simulator" "$work/bindings"
lipo -create \
  "$target_dir/aarch64-apple-ios-sim/release/$lib" \
  "$target_dir/x86_64-apple-ios/release/$lib" \
  -output "$work/simulator/$lib"

# The bindings are read from a host debug build of the same source (see build-android-rust.sh).
cargo build "${cargo_args[@]}" --quiet --lib
cargo run "${cargo_args[@]}" --quiet --features bindgen --bin uniffi-bindgen -- generate \
  --library "$target_dir/debug/libwe_phone_library.dylib" \
  --language swift \
  --config "$crate/uniffi.toml" \
  --no-format \
  --out-dir "$work/bindings"

# One crate defines the whole interface, so there is one of each file.
# UniFFI (0.32.2, its BridgingHeaderTemplate.h) quotes a field that is a Swift keyword, `open`, with
# backticks in the C header too, which clang rejects. A C header has no use for a backtick.
tr -d '`' <"$work/bindings/ad4m_phone_custodyFFI.h" >"$work/headers/ad4m_phone_custodyFFI.h"
cp "$work/bindings/ad4m_phone_custodyFFI.modulemap" "$work/headers/module.modulemap"
rm -rf "$swift_out" "$xcframework"
mkdir -p "$swift_out" "$(dirname "$xcframework")" "$test_out"
cp "$work/bindings/ad4m_phone_custody.swift" "$swift_out/"

xcodebuild -create-xcframework \
  -library "$target_dir/aarch64-apple-ios/release/$lib" -headers "$work/headers" \
  -library "$work/simulator/$lib" -headers "$work/headers" \
  -output "$xcframework"

# The origin vectors live with the crate's tests, wherever cargo took it from.
phone_manifest="$(cargo metadata "${cargo_args[@]}" --format-version 1 |
  node -e 'const m = JSON.parse(require("fs").readFileSync(0, "utf8")); process.stdout.write(m.packages.find((p) => p.name === "ad4m-phone-custody").manifest_path)')"
cp "$(dirname "$phone_manifest")/tests/origin_vectors.json" "$test_out/origin_vectors.json"

echo "XCFramework: $xcframework"
echo "Swift bindings: $swift_out/ad4m_phone_custody.swift"
