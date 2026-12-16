import Foundation

/// The identity store the app is built for: `Info.plist`'s `AD4MIdentityStoreURL` and
/// `AD4MIdentityStoreKeys` (comma-separated), which the build settings of the same names as the
/// desktop's and Android's environment variables fill in. The counterpart of Android's `BuildConfig`
/// fields.
enum StoreBuildConfig {
    static func read(_ info: [String: Any] = Bundle.main.infoDictionary ?? [:]) -> StoreConfig {
        let url = info["AD4MIdentityStoreURL"] as? String ?? ""
        let keys = info["AD4MIdentityStoreKeys"] as? String ?? ""
        return StoreConfig(
            url: url,
            keys: keys.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty })
    }
}
