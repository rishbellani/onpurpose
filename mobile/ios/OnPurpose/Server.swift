import Foundation

/// Rules for which address the app may open. The Android app follows the same ones.
enum Server {
    /// Turns what someone typed into "https://host", or nil if it is not usable.
    static func clean(_ typed: String?) -> String? {
        var s = (typed ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !s.isEmpty, !s.contains(" "), !s.contains("\\") else { return nil }
        if !s.contains("://") {
            let host = URLComponents(string: "https://" + s)?.host
            s = (host.map(isHome) == true ? "http://" : "https://") + s
        }
        guard let u = URLComponents(string: s), let scheme = u.scheme?.lowercased(), let host = u.host?.lowercased(), !host.isEmpty, u.user == nil, u.password == nil else { return nil }
        // Without https, anyone on the way could read the password.
        guard scheme == "https" || (scheme == "http" && isHome(host)) else { return nil }
        guard isHome(host) || host.contains(".") else { return nil }
        let usual = u.port == nil || u.port == (scheme == "https" ? 443 : 80)
        return "\(scheme)://\(host)" + (usual ? "" : ":\(u.port!)")
    }

    static func isHome(_ host: String) -> Bool {
        let h = host.lowercased()
        return h == "localhost" || h.hasSuffix(".local")
            || h.range(of: #"^((127|10)\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$"#, options: .regularExpression) != nil
    }

    static func owns(_ server: String, _ url: URL) -> Bool { clean(url.absoluteString) == server }

    /// The address to open when a platform sign-in hands back "onpurpose://oauth/<platform>?…".
    static func returnPath(_ url: URL) -> String? {
        guard url.scheme == "onpurpose", url.host == "oauth", let q = URLComponents(url: url, resolvingAgainstBaseURL: false)?.percentEncodedQuery,
              url.lastPathComponent.range(of: "^[a-z]+$", options: .regularExpression) != nil else { return nil }
        return "/oauth/\(url.lastPathComponent)?\(q)"
    }
}
