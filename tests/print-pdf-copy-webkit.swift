// Invoked only inside a temporary directory by print-pdf-copy-macos.py.
// No physical printer, print panel, persistent website store or existing file.
import AppKit
import WebKit
import PDFKit

@MainActor final class PrintProbe: NSObject, WKNavigationDelegate {
    let web: WKWebView
    let window = NSWindow(contentRect: NSMakeRect(-10000, -10000, 1040, 800),
                          styleMask: [.borderless], backing: .buffered, defer: false)
    let prepared: Bool
    let file: URL

    init(html: URL, prepared: Bool) {
        self.file = html
        self.prepared = prepared
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.addUserScript(WKUserScript(source: """
        window.ipc={postMessage:async raw=>{
          const {op,id,first,count,documentId,plan}=JSON.parse(raw);
          if(op==='readWindow'){
            const pages=await readWebPages(window.fixture,first,count);
            rillNative({type:'windowData',id,documentId,pages});
          }
          if(op==='print')window.captured=true;
          if(op==='pdfCopy')window.recipe=plan;
        }};
        """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web = WKWebView(frame: NSMakeRect(0,0,1040,800), configuration: config)
        super.init()
    }
    func run() {
        window.contentView = web
        web.navigationDelegate = self
        web.loadFileURL(file, allowingReadAccessTo: file)
        DispatchQueue.main.asyncAfter(deadline: .now()+22) { exit(2) }
    }
    @objc nonisolated func done(_ operation: NSPrintOperation, success: Bool, info: UnsafeMutableRawPointer?) {
        exit(success ? 0 : 1)
    }
    func webView(_ view: WKWebView, didFinish navigation: WKNavigation!) {
        let script = #"""
        const wait=async ready=>{
          for(let i=0;i<260;i++){
            if(ready())return;
            await new Promise(resolve=>setTimeout(resolve,30));
          }
          throw Error('Print timeout');
        };
        await wait(()=>document.body.dataset.ready);
        const source='\ufeff---\r\ntitle: 稿件测试 🪐\r\nauthor: 小赵\r\nkeywords: [杭州,桂花]\r\ncreator: 本地测试\r\nsubject: 散文\r\n---\r\n\r\n'+
          '[toc]\n\n# 杭州\n\n## 秋天的第一棵桂树\n\n路过街角。\n\n'+
          ('<!-- 隐藏 '+'附'.repeat(16000)+' -->\n\n').repeat(48)+
          '### 树下\n\n|花|数|\n|--|--:|\n|桂花|3|\n\n<!-- pagebreak -->\n\n# 苏州\n\n## 桂花\n\n一路闻到甜香。';
        window.fixture=new File([source],'图书.md');
        rillNative({...await readWebPage(fixture,0),type:'opened',documentId:7});
        if(!state.large)throw Error('Expected a long manuscript');
        printExportOptions.edit();
        const form=document.querySelector('#print-settings form');
        form.elements.yaml.checked=true;
        form.elements.cover.checked=true;
        form.elements.pdfCopy.checked=prepared;
        await wait(()=>!form.querySelector('[type=submit]').disabled);
        form.requestSubmit();
        $('#export').click();$('#print').click();
        await wait(()=>window.captured);
        await document.fonts.ready;
        $('#export').click();
        if(prepared)$('#print-pdf-copy').click();
        return JSON.stringify(window.recipe??null);
        """#
        view.callAsyncJavaScript(script, arguments: ["prepared":prepared], in:nil, in:.page) { result in
            guard case .success(let data) = result, let recipe = data as? String else {
                print(result);exit(3)
            }
            print(recipe)
            let dest = URL(fileURLWithPath: FileManager.default.currentDirectoryPath, isDirectory:true)
                .appendingPathComponent(self.prepared ? "print.pdf" : "ordinary.pdf")
            guard !FileManager.default.fileExists(atPath: dest.path) else { exit(4) }
            let info = NSPrintInfo.shared.copy() as! NSPrintInfo
            info.paperSize = NSSize(width:612, height:792)
            info.leftMargin = 0; info.rightMargin = 0; info.topMargin = 0; info.bottomMargin = 0
            info.jobDisposition = .save
            info.horizontalPagination = .fit
            info.verticalPagination = .automatic
            info.dictionary()[NSPrintInfo.AttributeKey.allPages] = false
            info.dictionary()[NSPrintInfo.AttributeKey.firstPage] = 1
            info.dictionary()[NSPrintInfo.AttributeKey.lastPage] = 6
            info.dictionary()[NSPrintInfo.AttributeKey.jobSavingURL] = dest
            let operation = view.printOperation(with: info)
            operation.canSpawnSeparateThread = true
            operation.showsPrintPanel = false
            operation.showsProgressPanel = false
            operation.view?.frame = NSRect(origin:.zero, size:info.paperSize)
            // The asynchronous WebKit print view must keep servicing AppKit
            // pagination callbacks. A synchronous run can produce blank pages.
            DispatchQueue.main.asyncAfter(deadline: .now()+0.2) {
                operation.runModal(for:self.window, delegate:self,
                    didRun:#selector(PrintProbe.done(_:success:info:)), contextInfo:nil)
            }
        }
    }
}

func inspectCopy() throws {
    guard let pdf = PDFDocument(url: URL(fileURLWithPath: "copy.pdf")),
          let attrs = pdf.documentAttributes, let root = pdf.outlineRoot else { exit(5) }
    var bookmarks = [[Any]]()
    func visit(_ node: PDFOutline, level: Int) {
        for n in 0..<node.numberOfChildren {
            guard let item = node.child(at:n), let title = item.label,
                  let dest = item.destination, let page = dest.page else { exit(6) }
            bookmarks.append([level,title,pdf.index(for:page)+1,dest.point.x,dest.point.y])
            visit(item,level:level+1)
        }
    }
    visit(root,level:1)
    var output: [String:Any] = ["pages":pdf.pageCount,"outline":bookmarks]
    for key in ["Title","Author","Subject","Creator","Keywords"] { output[key] = attrs[key] }
    FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject:output))
}

if CommandLine.arguments.count==2 && CommandLine.arguments[1]=="inspect" {
    try inspectCopy()
} else if CommandLine.arguments.count==3 && ["ordinary","prepare"].contains(CommandLine.arguments[1]) {
    let app = NSApplication.shared
    app.setActivationPolicy(.prohibited)
    let probe = PrintProbe(html:URL(fileURLWithPath:CommandLine.arguments[2]),
                           prepared:CommandLine.arguments[1]=="prepare")
    probe.run()
    app.run()
} else { exit(7) }
