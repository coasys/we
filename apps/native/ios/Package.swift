// swift-tools-version: 5.9
// Unbuilt sketch — the XCFramework product is the piece a Mac must supply
// (see README); everything else is plain SwiftPM.
import PackageDescription

let package = Package(
    name: "WeIdentity",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "WeIdentity", targets: ["WeIdentity"]),
    ],
    targets: [
        .binaryTarget(
            name: "WeFfi",
            path: "Frameworks/WeFfi.xcframework"
        ),
        .target(
            name: "WeIdentity",
            dependencies: ["WeFfi"],
            path: "Sources/WeIdentity",
            resources: [.copy("Resources/coasys.bundle.json")]
        ),
    ]
)
