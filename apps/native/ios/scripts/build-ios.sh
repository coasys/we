#!/usr/bin/env bash
# Builds what the Simulator app needs from crates/renderer/we-ffi, then the app:
#   Frameworks/WeFfi.xcframework  staticlibs for aarch64-apple-ios and aarch64-apple-ios-sim
#   Generated/we_ffi.swift        the UniFFI Swift bindings (compiled as the WeFfi module)
#   Sources/WeIdentity/Resources/coasys.bundle.json
# then `xcodegen generate` and an arm64 Simulator build. All four outputs are gitignored.
# Needs Xcode, xcodegen and the two rustup targets. Run from anywhere.
set -euo pipefail
IOS="$(cd "$(dirname "$0")/.." && pwd)"
ROOT="$(cd "$IOS/../../.." && pwd)"
R="$ROOT/crates/renderer"
cd "$R"
rustup target add aarch64-apple-ios aarch64-apple-ios-sim
cargo build -p we-ffi --release
rm -rf we-ffi/generated/swift
cargo run -q -p we-ffi --release --features cli --bin uniffi-bindgen -- \
  generate target/release/libwe_ffi.dylib --language swift --out-dir we-ffi/generated/swift
for t in aarch64-apple-ios aarch64-apple-ios-sim; do
  cargo rustc -p we-ffi --release --target "$t" --crate-type staticlib
done
H="$(mktemp -d)"
cp we-ffi/generated/swift/we_ffiFFI.h "$H/"
cp we-ffi/generated/swift/we_ffiFFI.modulemap "$H/module.modulemap"
rm -rf "$IOS/Frameworks/WeFfi.xcframework"
mkdir -p "$IOS/Frameworks" "$IOS/Generated" "$IOS/Sources/WeIdentity/Resources"
xcodebuild -create-xcframework \
  -library target/aarch64-apple-ios/release/libwe_ffi.a -headers "$H" \
  -library target/aarch64-apple-ios-sim/release/libwe_ffi.a -headers "$H" \
  -output "$IOS/Frameworks/WeFfi.xcframework"
rm -rf "$H"
cp we-ffi/generated/swift/we_ffi.swift "$IOS/Generated/"
cp "$ROOT/bundles/coasys.bundle.json" "$IOS/Sources/WeIdentity/Resources/"
cd "$IOS"
xcodegen generate
# arm64 only: the XCFramework has no x86_64 Simulator slice.
xcodebuild -project WeIdentity.xcodeproj -scheme WeIdentity -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' ARCHS=arm64 ONLY_ACTIVE_ARCH=NO build
