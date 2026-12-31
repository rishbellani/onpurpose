import AuthenticationServices
import UIKit
import WebKit

extension UIColor {
    convenience init(light: Int, dark: Int) {
        self.init { t in
            let v = t.userInterfaceStyle == .dark ? dark : light
            return UIColor(red: CGFloat(v >> 16 & 255) / 255, green: CGFloat(v >> 8 & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: 1)
        }
    }
    static let ground = UIColor(light: 0xF3F6F3, dark: 0x0F1713), ink = UIColor(light: 0x14211B, dark: 0xEAF1EC), soft = UIColor(light: 0x536159, dark: 0x9FB0A5)
    static let signal = UIColor(light: 0xD63C18, dark: 0xFF6B48), signalInk = UIColor(light: 0xFFFFFF, dark: 0x1B0A05), bad = UIColor(light: 0xB3261E, dark: 0xFF8F86)
}

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    func application(_ app: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        window = UIWindow(frame: UIScreen.main.bounds)
        window?.rootViewController = MainController()
        window?.makeKeyAndVisible()
        return true
    }
    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        (window?.rootViewController as? MainController)?.handBack(url) ?? false
    }
}

/// OnPurpose on a phone: the app from your server, with downloads and sign-ins wired to iOS.
final class MainController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, ASWebAuthenticationPresentationContextProviding {
    private var web: WKWebView?
    private var server: String?
    private var signIn: ASWebAuthenticationSession?
    private var saved: [ObjectIdentifier: URL] = [:]

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .ground
        server = Server.clean(UserDefaults.standard.string(forKey: "server")) ?? Server.clean(Bundle.main.object(forInfoDictionaryKey: "OnPurposeServer") as? String)
        server == nil ? askServer() : open("/app")
    }

    private func fill(_ v: UIView) {
        view.subviews.forEach { $0.removeFromSuperview() }
        v.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(v)
        let g = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([v.topAnchor.constraint(equalTo: g.topAnchor), v.bottomAnchor.constraint(equalTo: view.bottomAnchor), v.leadingAnchor.constraint(equalTo: g.leadingAnchor), v.trailingAnchor.constraint(equalTo: g.trailingAnchor)])
    }

    private func open(_ path: String) {
        guard let server, let url = URL(string: server + path) else { return askServer() }
        let c = WKWebViewConfiguration()
        c.allowsInlineMediaPlayback = true
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1"
        c.applicationNameForUserAgent = "OnPurposeApp/\(version)"
        let w = WKWebView(frame: .zero, configuration: c)
        w.navigationDelegate = self
        w.uiDelegate = self
        w.allowsBackForwardNavigationGestures = true
        w.isOpaque = false
        w.backgroundColor = .ground
        web = w
        fill(w)
        w.load(URLRequest(url: url))
    }

    // MARK: where links go
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = a.request.url, let server else { return decisionHandler(.cancel) }
        if Server.owns(server, url) || url.scheme == "about" || url.scheme == "blob" { return decisionHandler(a.shouldPerformDownload ? .download : .allow) }
        decisionHandler(.cancel)
        if a.targetFrame?.isMainFrame ?? true { leave(url) }
    }
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = a.request.url, let server { if Server.owns(server, url) { w.load(a.request) } else { leave(url) } }
        return nil
    }
    private func leave(_ url: URL) {
        if url.absoluteString == "onpurpose://server" { return askServer() }
        guard let scheme = url.scheme, ["https", "http", "mailto"].contains(scheme) else { return }
        let q = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        guard scheme == "https", q.contains(where: { $0.name == "redirect_uri" }) else { return UIApplication.shared.open(url) }
        // Platforms refuse sign-ins inside an app window, so they get the system's own sheet.
        let s = ASWebAuthenticationSession(url: url, callbackURLScheme: "onpurpose") { [weak self] back, _ in
            if let back { _ = self?.handBack(back) }
        }
        s.presentationContextProvider = self
        signIn = s
        s.start()
    }
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor { view.window ?? ASPresentationAnchor() }

    /// A platform sign-in finished. The server checks it against this app's own session.
    func handBack(_ url: URL) -> Bool {
        guard let server, let path = Server.returnPath(url), let to = URL(string: server + path) else { return false }
        if let web, web.superview != nil { web.load(URLRequest(url: to)) } else { open(path) }
        return true
    }

    // MARK: trouble
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) {
        let e = e as NSError
        // Cancelled loads and downloads are not failures.
        if e.code == NSURLErrorCancelled || (e.domain == "WebKitErrorDomain" && e.code == 102) { return }
        let host = server.flatMap { URL(string: $0)?.host } ?? "your server"
        fill(screen("Can’t reach OnPurpose", "Check your internet connection. The server at \(host) may also be down.", [
            button("Try again", main: true) { [weak self] in self?.open("/app") }, button("Use another server", main: false) { [weak self] in self?.askServer() },
        ]))
    }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { open("/app") }

    // MARK: downloads
    func webView(_ w: WKWebView, decidePolicyFor r: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        let attached = (r.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition")?.lowercased().hasPrefix("attachment") ?? false
        decisionHandler(attached || !r.canShowMIMEType ? .download : .allow)
    }
    func webView(_ w: WKWebView, navigationResponse: WKNavigationResponse, didBecome d: WKDownload) { d.delegate = self }
    func webView(_ w: WKWebView, navigationAction: WKNavigationAction, didBecome d: WKDownload) { d.delegate = self }
    func download(_ d: WKDownload, decideDestinationUsing r: URLResponse, suggestedFilename name: String, completionHandler: @escaping (URL?) -> Void) {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let file = dir.appendingPathComponent((name as NSString).lastPathComponent)
        saved[ObjectIdentifier(d)] = file
        completionHandler(file)
    }
    func downloadDidFinish(_ d: WKDownload) {
        guard let file = saved.removeValue(forKey: ObjectIdentifier(d)) else { return }
        let s = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        s.popoverPresentationController?.sourceView = view
        s.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 0, height: 0)
        present(s, animated: true)
    }

    // MARK: the two screens the app draws itself
    private func askServer() {
        let field = UITextField()
        field.placeholder = "example.com"
        field.accessibilityLabel = "Web address"
        field.text = server
        field.borderStyle = .roundedRect
        field.font = .preferredFont(forTextStyle: .body)
        field.keyboardType = .URL
        field.autocapitalizationType = .none
        field.autocorrectionType = .no
        field.heightAnchor.constraint(greaterThanOrEqualToConstant: 48).isActive = true
        let problem = label("", .subheadline, .bad)
        var go: UIButton!
        go = button("Connect", main: true) { [weak self] in
            guard let s = Server.clean(field.text) else { problem.text = "That address can’t be used. It should look like example.com and use https."; return }
            field.resignFirstResponder()
            problem.text = ""
            go.isEnabled = false
            Task { @MainActor in
                let ok = await Self.isOnPurpose(s)
                go.isEnabled = true
                guard ok else { problem.text = "OnPurpose was not found there. Check the address and try again."; return }
                self?.server = s
                UserDefaults.standard.set(s, forKey: "server")
                self?.open("/app")
            }
        }
        fill(screen("Where is your OnPurpose?", "Type the web address you use to open it.", [field, problem, go]))
    }
    private static func isOnPurpose(_ s: String) async -> Bool {
        guard let url = URL(string: s + "/app.webmanifest") else { return false }
        let r = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 12)
        guard let (data, res) = try? await URLSession.shared.data(for: r), (res as? HTTPURLResponse)?.statusCode == 200, let end = res.url, Server.owns(s, end) else { return false }
        return String(decoding: data.prefix(4096), as: UTF8.self).contains("\"OnPurpose\"")
    }
    private func label(_ s: String, _ style: UIFont.TextStyle, _ color: UIColor) -> UILabel {
        let l = UILabel(); l.text = s; l.font = .preferredFont(forTextStyle: style); l.adjustsFontForContentSizeCategory = true; l.textColor = color; l.numberOfLines = 0; return l
    }
    private func button(_ s: String, main: Bool, _ run: @escaping () -> Void) -> UIButton {
        var c = main ? UIButton.Configuration.filled() : UIButton.Configuration.bordered()
        c.title = s; c.baseBackgroundColor = main ? .signal : nil; c.baseForegroundColor = main ? .signalInk : .ink; c.buttonSize = .large
        return UIButton(configuration: c, primaryAction: UIAction { _ in run() })
    }
    private func screen(_ title: String, _ body: String, _ rest: [UIView]) -> UIView {
        let t = label(title, .largeTitle, .ink)
        t.font = UIFontMetrics(forTextStyle: .largeTitle).scaledFont(for: .systemFont(ofSize: 30, weight: .bold))
        t.accessibilityTraits = .header
        let stack = UIStackView(arrangedSubviews: [t, label(body, .body, .soft)] + rest)
        stack.axis = .vertical; stack.spacing = 14
        stack.translatesAutoresizingMaskIntoConstraints = false
        let scroll = UIScrollView()
        scroll.addSubview(stack)
        scroll.keyboardDismissMode = .interactive
        let c = scroll.contentLayoutGuide, f = scroll.frameLayoutGuide
        NSLayoutConstraint.activate([stack.topAnchor.constraint(equalTo: c.topAnchor, constant: 72), stack.bottomAnchor.constraint(equalTo: c.bottomAnchor, constant: -28), stack.leadingAnchor.constraint(equalTo: f.leadingAnchor, constant: 28), stack.trailingAnchor.constraint(equalTo: f.trailingAnchor, constant: -28)])
        return scroll
    }
}
