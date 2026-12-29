// Measure the packaged MathML in the macOS system layout engine. No network,
// document access, automation privileges or window focus are required.
import AppKit
import WebKit

@MainActor
final class Probe: NSObject, WKNavigationDelegate {
    let view = WKWebView(frame: NSRect(x: 0, y: 0, width: 1024, height: 880))
    func run(_ html: String) {
        view.navigationDelegate = self
        view.loadHTMLString(html, baseURL: nil)
        DispatchQueue.main.asyncAfter(deadline: .now() + 12) {
            print("Timeout waiting for equation metrics")
            exit(2)
        }
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        webView.callAsyncJavaScript("""
        const math = document.querySelector('math[display="block"]');
        if (!math) throw Error('Missing display math');
        const cell = math.querySelector('mtd:nth-child(2)');
        const tag = math.querySelector('mtd:last-child mtext');
        const rect = e => e.getBoundingClientRect();
        rect(math);
        await document.fonts.ready;
        const metrics = () => {
          const outer = rect(math);
          const left = rect(cell.firstElementChild), right = rect(cell.lastElementChild);
          const label = rect(tag);
          return [outer.width, rect(math).width, rect(math.firstElementChild).width,
            (left.left+right.right-outer.left-outer.right)/2, outer.right-label.right, label.left-right.right];
        };
        const results=[];
        for (const width of [800,520,370]) {
          math.parentElement.style.width=width+'px';
          const metricsNow=metrics();
          const [outer,_,table,center,inset,gap]=metricsNow;
          if (Math.abs(outer-width)>1 || Math.abs(outer-table)>1 ||
              Math.abs(center)>1 || Math.abs(inset)>1 || gap<2)
              throw Error('Equation tag or contents misplaced: '+metricsNow.join(', '));
          results.push(width);
        }
        return results.join(', ');
        """, arguments: [:], in: nil, in: .page) { result in
            switch result {
            case .success(let value):
                print("WebKit verified centered formula, no overlap and right-aligned number at widths",value)
                exit(0)
            case .failure(let error):
                print(error)
                exit(1)
            }
        }
    }
}
_ = NSApplication.shared
let probe = Probe()
let page = try String(contentsOfFile: "dist/index.html", encoding: .utf8)
let body = String(page.prefix(upTo: page.range(of: "<body>")!.lowerBound))
let doc = try String(contentsOfFile: "dist/example.html", encoding: .utf8)
let formula = doc[doc.range(of: "<math display=")!.lowerBound..<doc.range(of: "</math>")!.upperBound]
probe.run(body + "<body><header></header><main><article class='continuous' id='paper'><div class='flow-run'><section class='block math'>" + formula + "</section></div></article></main></body>")
RunLoop.main.run()
