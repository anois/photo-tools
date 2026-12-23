// The engine of Safari as a program for the tests, see webkit.mjs. One JSON
// command per line on stdin, one answer per line on stdout:
//   {id, load: url}   {id, eval: function body}   {id, size: [w, h]}   {id, shot: file}
//   {id, result} or {id, error};  {log: text} for errors on the page
// Quits when stdin closes. argv[1]: file with a script to run first in every document.
import Cocoa
import WebKit

func say(_ m: [String: Any]) {
  var line = try! JSONSerialization.data(withJSONObject: m)
  line.append(10)
  FileHandle.standardOutput.write(line)
}

class Host: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
  let view: WKWebView, window: NSWindow
  var loading = 0

  init(prelude: String) {
    let c = WKWebViewConfiguration()
    c.websiteDataStore = .nonPersistent()
    c.userContentController.addUserScript(WKUserScript(source: prelude, injectionTime: .atDocumentStart, forMainFrameOnly: false))
    view = WKWebView(frame: NSRect(x: 0, y: 0, width: 1440, height: 900), configuration: c)
    // Nobody sees the window: far off the screen, behind everything, no mouse.
    window = NSWindow(contentRect: view.frame, styleMask: [.borderless], backing: .buffered, defer: false)
    super.init()
    c.userContentController.add(self, name: "log")
    view.navigationDelegate = self
    view.uiDelegate = self
    // WebKit stops drawing in a window that cannot be seen; the tests need it to go on.
    let occlusion = NSSelectorFromString("_setWindowOcclusionDetectionEnabled:")
    if view.responds(to: occlusion) {
      typealias Set = @convention(c) (NSObject, Selector, Bool) -> Void
      unsafeBitCast(view.method(for: occlusion), to: Set.self)(view, occlusion, false)
    }
    window.contentView = view
    window.ignoresMouseEvents = true
    window.setFrameOrigin(NSPoint(x: -20000, y: -20000))
    window.orderBack(nil)
  }

  func webView(_ v: WKWebView, didFinish n: WKNavigation!) { say(["id": loading, "result": NSNull()]) }
  func webView(_ v: WKWebView, didFail n: WKNavigation!, withError e: Error) { say(["id": loading, "error": e.localizedDescription]) }
  func webView(_ v: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { say(["id": loading, "error": e.localizedDescription]) }
  func webViewWebContentProcessDidTerminate(_ v: WKWebView) { say(["log": "the page crashed"]); exit(3) }
  func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { say(["log": "\(m.body)"]) }
  func webView(_ v: WKWebView, runJavaScriptConfirmPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler done: @escaping (Bool) -> Void) { done(true) }

  func run(_ m: [String: Any]) {
    let id = m["id"] as! Int
    if let url = m["load"] as? String {
      loading = id
      view.load(URLRequest(url: URL(string: url)!))
    } else if let body = m["eval"] as? String {
      view.callAsyncJavaScript(body, arguments: [:], in: nil, in: .page) { r in
        switch r {
        case .success(let x): say(["id": id, "result": x as? String ?? NSNull()])
        case .failure(let e):
          let info = (e as NSError).userInfo
          say(["id": id, "error": "\(info["WKJavaScriptExceptionMessage"] ?? e.localizedDescription)"])
        }
      }
    } else if let s = m["size"] as? [Double] {
      window.setContentSize(NSSize(width: s[0], height: s[1]))
      say(["id": id, "result": NSNull()])
    } else if let file = m["shot"] as? String {
      view.takeSnapshot(with: nil) { image, e in
        guard let t = image?.tiffRepresentation, let png = NSBitmapImageRep(data: t)?.representation(using: .png, properties: [:]),
              (try? png.write(to: URL(fileURLWithPath: file))) != nil else { return say(["id": id, "error": "no picture"]) }
        say(["id": id, "result": NSNull()])
      }
    }
  }
}

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let host = Host(prelude: try! String(contentsOfFile: CommandLine.arguments[1], encoding: .utf8))
Thread.detachNewThread {
  while let line = readLine() {
    let m = try! JSONSerialization.jsonObject(with: Data(line.utf8)) as! [String: Any]
    DispatchQueue.main.async { host.run(m) }
  }
  exit(0)
}
app.run()
