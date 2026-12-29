// WKWebView module cloning and cancellation, without any system clipboard.
import AppKit
import WebKit
@MainActor
final class StatsProbe: NSObject, WKNavigationDelegate {
    let view = WKWebView(frame: NSRect(x: 0, y: 0, width: 800, height: 600))
    func run(_ path: String) {
        view.navigationDelegate = self
        let file=URL(fileURLWithPath:path)
        view.loadFileURL(file,allowingReadAccessTo:file)
        DispatchQueue.main.asyncAfter(deadline:.now()+20){ exit(2) }
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        webView.callAsyncJavaScript("""
            while(!document.body.dataset.ready) await new Promise(done=>setTimeout(done,40));
            const raw='**文字** [Rust](https://example.invalid)\\n\\n'.repeat(12000);
            const s=await new Promise(done=>selectedStats.read(raw,done));
            if(s.words!==36000||s.characters!==raw.length)throw Error(JSON.stringify(s));
            const late=[];
            selectedStats.read(raw+'foo',s=>late.push(s.words));
            const short=await new Promise(done=>selectedStats.read('中文',done));
            if(late.length||short.words!==2)throw Error('stale result');
            return JSON.stringify(s);
        """,arguments:[:],in:nil,in:.page){ result in
            switch result {
            case .success(let value): print("PASS WebKit",value);exit(0)
            case .failure(let error): print((error as NSError).userInfo);exit(1)
            }
        }
    }
}
MainActor.assumeIsolated {
    _ = NSApplication.shared
    let probe=StatsProbe()
    probe.run(CommandLine.arguments.dropFirst().first ?? "target/preview/index.html")
    withExtendedLifetime(probe){ RunLoop.main.run() }
}
