// swift tests/webkit-startup.swift before.html after.html
// Alternating loads in a single windowless WKWebView. Skips two warm-up pairs.
// Measures navigation to editor ready, separately from OS and process launch.
import AppKit
import WebKit

@MainActor
final class Startup: NSObject, WKNavigationDelegate {
    let view = WKWebView(frame: NSRect(x:0,y:0,width:1040,height:800))
    let paths = CommandLine.arguments.dropFirst().map { URL(fileURLWithPath: $0) }
    var times = [[Double](),[Double]()]
    var run = 0
    var slot: Int { [0,1,1,0][run % 4] }
    func begin() {
        guard paths.count == 2 else { exit(1) }
        let script = WKUserScript(source: """
        new MutationObserver((_,observer)=>{
          if(document.body?.dataset.ready){
            window.readyMS=performance.now(); observer.disconnect();
          }
        }).observe(document,{attributes:true,subtree:true,attributeFilter:['data-ready']});
        """, injectionTime:.atDocumentStart,forMainFrameOnly:true)
        view.configuration.userContentController.addUserScript(script)
        view.navigationDelegate = self
        DispatchQueue.main.asyncAfter(deadline:.now()+55){exit(2)}
        load()
    }
    func load() {
        let file = paths[slot]
        view.loadFileURL(file,allowingReadAccessTo:file)
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        webView.callAsyncJavaScript("""
        while (!window.readyMS) await new Promise(f=>setTimeout(f,20));
        return window.readyMS;
        """,arguments:[:],in:nil,in:.page){ [self] reply in
            guard case let .success(raw) = reply, let ms = raw as? Double else {exit(1)}
            if run>=4 { times[slot].append(ms) }
            run+=1
            if run == 28 {
                for list in times {
                    let s = list.sorted()
                    print("samples",list,"median",(s[5]+s[6])/2,"ms")
                }
                exit(0)
            }
            load()
        }
    }
}
MainActor.assumeIsolated {
    _ = NSApplication.shared
    let driver = Startup()
    driver.begin()
    withExtendedLifetime(driver){RunLoop.main.run()}
}
