import Network
import SwiftUI
import UIKit
import WebKit

// The app is the web app, packed into the "public" folder (scripts/bundle-web.mjs)
// and served to a web view by a small server inside the app. A real http address
// on the phone itself gives the web app what it has on a computer: microphone,
// saved voice files (Cache API) and the headers that allow several threads.

struct WebAppView: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> WebAppController { WebAppController() }
    func updateUIViewController(_ controller: WebAppController, context: Context) {}
}

/// Serves the packed files to this phone only.
final class LocalServer {
    // A fixed port: saved settings and progress belong to this address.
    static let port: UInt16 = 47321
    private let root: URL
    private let queue = DispatchQueue(label: "app.aayati.server", attributes: .concurrent)
    private var listener: NWListener?

    init(root: URL) { self.root = root.standardizedFileURL }

    private static let types: [String: String] = [
        "html": "text/html; charset=utf-8", "js": "text/javascript", "mjs": "text/javascript", "css": "text/css",
        "json": "application/json", "webmanifest": "application/manifest+json", "wasm": "application/wasm",
        "svg": "image/svg+xml", "png": "image/png", "jpg": "image/jpeg", "webp": "image/webp", "ico": "image/x-icon",
        "woff2": "font/woff2", "woff": "font/woff", "ttf": "font/ttf", "mp3": "audio/mpeg", "wav": "audio/wav",
        "txt": "text/plain; charset=utf-8", "md": "text/plain; charset=utf-8",
    ]

    /// Starts listening (again, if iOS closed it in the background); `ready` runs on the main thread.
    func start(ready: @escaping () -> Void) {
        if let listener, listener.state == .ready { ready(); return }
        listener?.cancel()
        let parameters = NWParameters.tcp
        parameters.allowLocalEndpointReuse = true
        parameters.requiredLocalEndpoint = NWEndpoint.hostPort(host: "127.0.0.1", port: NWEndpoint.Port(rawValue: Self.port)!)
        guard let next = try? NWListener(using: parameters) else { return }
        next.newConnectionHandler = { [weak self] connection in
            connection.start(queue: self?.queue ?? .global())
            self?.read(connection, received: Data())
        }
        next.stateUpdateHandler = { state in
            if case .ready = state { DispatchQueue.main.async(execute: ready) }
        }
        listener = next
        next.start(queue: queue)
    }

    private func read(_ connection: NWConnection, received: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 16 * 1024) { [weak self] data, _, complete, error in
            var all = received
            if let data { all.append(data) }
            if all.range(of: Data("\r\n\r\n".utf8)) != nil {
                self?.respond(connection, to: String(decoding: all, as: UTF8.self))
            } else if complete || error != nil || all.count > 64 * 1024 {
                connection.cancel()
            } else {
                self?.read(connection, received: all)
            }
        }
    }

    private func respond(_ connection: NWConnection, to request: String) {
        let lines = request.components(separatedBy: "\r\n")
        let parts = lines.first?.split(separator: " ") ?? []
        guard parts.count >= 2, parts[0] == "GET" || parts[0] == "HEAD" else { return fail(connection, "405 Method Not Allowed") }
        var path = String(parts[1].split(separator: "?", maxSplits: 1).first ?? "/")
        path = path.removingPercentEncoding ?? path
        if path == "/" { path = "/index.html" }
        let file = root.appendingPathComponent(String(path.dropFirst())).standardizedFileURL
        var isDirectory: ObjCBool = false
        guard file.path.hasPrefix(root.path + "/"),
              FileManager.default.fileExists(atPath: file.path, isDirectory: &isDirectory), !isDirectory.boolValue,
              let size = (try? FileManager.default.attributesOfItem(atPath: file.path))?[.size] as? Int,
              let handle = try? FileHandle(forReadingFrom: file) else { return fail(connection, "404 Not Found") }

        // Audio players ask for a part of a file.
        var from = 0
        var to = size - 1
        var partial = false
        if let range = lines.first(where: { $0.lowercased().hasPrefix("range:") })?.split(separator: "=").last {
            let ends = range.split(separator: "-", omittingEmptySubsequences: false).map { Int($0.trimmingCharacters(in: .whitespaces)) }
            if ends.count == 2 {
                if let first = ends[0] { from = first; to = min(ends[1] ?? size - 1, size - 1) } else if let last = ends[1] { from = max(0, size - last) }
                partial = true
            }
        }
        guard size == 0 || (from >= 0 && from <= to) else { try? handle.close(); return fail(connection, "416 Range Not Satisfiable") }
        let length = size == 0 ? 0 : to - from + 1

        var head = "HTTP/1.1 \(partial ? "206 Partial Content" : "200 OK")\r\n"
        head += "Content-Type: \(Self.types[file.pathExtension.lowercased()] ?? "application/octet-stream")\r\n"
        head += "Content-Length: \(length)\r\nAccept-Ranges: bytes\r\n"
        if partial { head += "Content-Range: bytes \(from)-\(to)/\(size)\r\n" }
        head += "Cross-Origin-Opener-Policy: same-origin\r\nCross-Origin-Embedder-Policy: require-corp\r\n"
        head += "Cross-Origin-Resource-Policy: same-origin\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n"
        try? handle.seek(toOffset: UInt64(from))
        let remaining = parts[0] == "HEAD" ? 0 : length
        connection.send(content: Data(head.utf8), completion: .contentProcessed { [weak self] error in
            if error == nil { self?.stream(handle, remaining: remaining, over: connection) } else { try? handle.close(); connection.cancel() }
        })
    }

    /// The voice model is large: send it a megabyte at a time.
    private func stream(_ handle: FileHandle, remaining: Int, over connection: NWConnection) {
        guard remaining > 0, let chunk = try? handle.read(upToCount: min(remaining, 1 << 20)), !chunk.isEmpty else {
            try? handle.close()
            connection.send(content: nil, contentContext: .finalMessage, isComplete: true, completion: .contentProcessed { _ in connection.cancel() })
            return
        }
        connection.send(content: chunk, completion: .contentProcessed { [weak self] error in
            if error == nil { self?.stream(handle, remaining: remaining - chunk.count, over: connection) } else { try? handle.close(); connection.cancel() }
        })
    }

    private func fail(_ connection: NWConnection, _ status: String) {
        let response = "HTTP/1.1 \(status)\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        connection.send(content: Data(response.utf8), isComplete: true, completion: .contentProcessed { _ in connection.cancel() })
    }
}

final class WebAppController: UIViewController, WKUIDelegate, WKNavigationDelegate, WKDownloadDelegate {
    private let home = URL(string: "http://127.0.0.1:\(LocalServer.port)/")!
    private let server = LocalServer(root: Bundle.main.bundleURL.appendingPathComponent("public"))
    private var web: WKWebView!
    private var loaded = false
    private var download: URL?

    override func viewDidLoad() {
        super.viewDidLoad()
        let configuration = WKWebViewConfiguration()
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        web = WKWebView(frame: view.bounds, configuration: configuration)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.uiDelegate = self
        web.navigationDelegate = self
        // The web app handles the notch itself (viewport-fit=cover).
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.isOpaque = false
        view.backgroundColor = UIColor(red: 245 / 255, green: 243 / 255, blue: 236 / 255, alpha: 1)
        web.backgroundColor = view.backgroundColor
        view.addSubview(web)
        NotificationCenter.default.addObserver(self, selector: #selector(open), name: UIApplication.didBecomeActiveNotification, object: nil)
        open()
    }

    @objc private func open() {
        server.start { [weak self] in
            guard let self, !self.loaded else { return }
            self.loaded = true
            self.web.load(URLRequest(url: self.home))
        }
    }

    // iOS can end a web view that uses a lot of memory; start the page again.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.load(URLRequest(url: home)) }

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        // iOS still asks the person for the microphone itself.
        decisionHandler(origin.host == "127.0.0.1" ? .grant : .deny)
    }

    // Links elsewhere open in Safari; saved files go to the share sheet.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if action.shouldPerformDownload { return decisionHandler(.download) }
        if let url = action.request.url, ["http", "https", "mailto"].contains(url.scheme ?? ""), url.host != "127.0.0.1", action.targetFrame?.isMainFrame ?? true {
            UIApplication.shared.open(url)
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { UIApplication.shared.open(url) }
        return nil
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let destination = FileManager.default.temporaryDirectory.appendingPathComponent(suggestedFilename)
        try? FileManager.default.removeItem(at: destination)
        self.download = destination
        completionHandler(destination)
    }

    func downloadDidFinish(_ finished: WKDownload) {
        guard let file = download else { return }
        let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = view
        present(sheet, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }
}
