// Verify the embedded editor under the Mac's system engine without a visible
// window. DOM readiness is not a display timestamp.
import AppKit
import WebKit

@MainActor
final class GraphemeProbe: NSObject, WKNavigationDelegate {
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
          const tokens=['👩🏽‍💻','🪐','🇨🇳','👨‍👩‍👧‍👦','e\u0301','1️⃣','\r\n'];
          let cases=0;
          for(const token of tokens){
            for(const at of [0,1,4095,4096,4097,65536]){
              const text='x'.repeat(at)+token+'y'.repeat(8192);
              for(let i=at;i<at+token.length;i++){
                const [start,end]=graphemeAt(text,i);
                if(start!==at||end!==at+token.length)throw Error('wrong boundaries '+JSON.stringify({at,i,token,start,end}));
                cases++;
              }
            }
          }
          const prefix='x'.repeat(4096),tail='y'.repeat(75000)+'\r\n\r\n'+'正文🌏\r\n\n'.repeat(220000);
          const token=tokens[0];
          await webOpen(new File(['\ufeff',prefix,token,tail],'复核.md'));
          await flow.jump({page:0,offset:0});
          if(!state.raw)toggleSource();
          const f=active.field;
          if(f.value!==prefix)throw Error('wrong initial field');
          f.setSelectionRange(prefix.length,prefix.length);
          const press=(key,ctrlKey=false)=>{
            const event=new KeyboardEvent('keydown',{key,ctrlKey,bubbles:true,cancelable:true});
            if(active.field.dispatchEvent(event))throw Error('unhandled '+key);
          };
          const removed=()=>state.text.startsWith(prefix+'yyy')&&pageEdits.size===1;
          press('Delete');
          if(!removed())throw Error('Delete changed the ASCII neighbour at '+state.text.search(/[^x]/));
          press('z',true);
          await until(()=>!dirty&&active?.field,'undo');
          if(!state.text.startsWith(prefix+token+'yyy'))throw Error('undo failed');
          press('y',true);
          await until(removed,'redo');
          return JSON.stringify({cases,neighbours:state.text.slice(4093,4099),patches:pageEdits.size});
        """#,arguments:[:],in:nil,in:.page){ result in
            switch result {
            case .success(let value): print("PASS system WebKit graphemes",value);exit(0)
            case .failure(let error): print((error as NSError).userInfo);exit(1)
            }
        }
    }
}
MainActor.assumeIsolated {
    _ = NSApplication.shared
    let probe=GraphemeProbe()
    probe.run(CommandLine.arguments.dropFirst().first ?? "target/preview/index.html")
    withExtendedLifetime(probe){RunLoop.main.run()}
}
