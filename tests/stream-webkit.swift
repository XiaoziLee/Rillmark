// Verify the embedded editor under the Mac's system engine without a visible
// window. DOM readiness is not a display timestamp.
import AppKit
import WebKit

@MainActor
final class StreamProbe: NSObject, WKNavigationDelegate {
    let view = WKWebView(frame: NSRect(x:0,y:0,width:1040,height:800))
    func run(_ path:String) {
        view.navigationDelegate=self
        let file=URL(fileURLWithPath:path)
        view.loadFileURL(file,allowingReadAccessTo:file)
        DispatchQueue.main.asyncAfter(deadline:.now()+40){exit(2)}
    }
    func webView(_ webView:WKWebView,didFinish navigation:WKNavigation!) {
        webView.callAsyncJavaScript(#"""
          const pause=()=>new Promise(done=>setTimeout(done,25));
          async function until(fn,label){
            for(let i=0;i<200;i++){if(fn())return;await pause()}
            throw Error(label+' '+document.querySelector('#paper')?.textContent.slice(0,90));
          }
          await until(()=>document.body.dataset.ready,'editor');
          const wasm=new WebAssembly.Instance(editorModule).exports;
          if(!wasm.execute_scan)throw Error('missing scanner');
          let scans=0;
          const originalCall=call;
          call=arg=>{if(arg.op==='scanContext')scans++;return originalCall(arg)};
          const prefix='\ufeff# 开头\r\n\r\n';
          const example=['## 组件','$$\n\\frac{1}{\\sqrt{2}}\n$$','| 名 | 值 |\n| --- | ---: |\n| 地球 | 🌏 |','🦀 **Wrold**'].join('\n\n');
          const chunk='long body of text '.repeat(5)+'\r\n\r\n';
          const start=prefix+chunk.repeat(34500);
          const file=new File([start,example],'WK.md');
          await webOpen(file);
          await until(()=>state.large&&paper.querySelector('h1'),'first section');
          const at=new TextEncoder().encode(start).length;
          const jump={page:Math.floor(at/65536),offset:at%65536};
          await flow.jump(jump,undefined,false);
          await until(()=>paper.querySelector('mfrac msqrt')&&paper.querySelector('td')&&
             paper.querySelector('strong')?.textContent==='Wrold','target');
          if(!scans||paper.querySelector('td:last-child').textContent!=='🌏')throw Error('table or context');
          paper.querySelector('strong').click();
          const field=active.field;
          field.setSelectionRange(field.value.indexOf('Wrold'),field.value.indexOf('Wrold')+5);
          field.setRangeText('World',field.selectionStart,field.selectionEnd,'end');
          field.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertReplacementText'}));
          if(!dirty||!pageEdits.size)throw Error('missing patch');
          await flow.jump({page:0,offset:0},undefined,false);
          await until(()=>paper.querySelector('h1')?.textContent==='开头','return');
          await flow.jump(jump,undefined,false);
          await until(()=>paper.querySelector('strong')?.textContent==='World','replay');
          return JSON.stringify({bytes:file.size,scans,patches:pageEdits.size,heading:paper.querySelector('h2').textContent});
        """#,arguments:[:],in:nil,in:.page){ result in
            switch result {
            case .success(let value): print("PASS WebKit stream",value);exit(0)
            case .failure(let error): print((error as NSError).userInfo);exit(1)
            }
        }
    }
}
MainActor.assumeIsolated {
    _ = NSApplication.shared
    let probe=StreamProbe()
    probe.run(CommandLine.arguments.dropFirst().first ?? "target/preview/index.html")
    withExtendedLifetime(probe){RunLoop.main.run()}
}
