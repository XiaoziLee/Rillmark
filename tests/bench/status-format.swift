import AppKit
import WebKit

let launchT=ProcessInfo.processInfo.systemUptime
@MainActor func since() -> Double {(ProcessInfo.processInfo.systemUptime-launchT)*1000}
@MainActor final class Probe:NSObject,WKNavigationDelegate {
 let web:WKWebView
 var timings=[String:Double]()
 override init(){
  timings["app"]=since()
  let cfg=WKWebViewConfiguration()
  cfg.websiteDataStore = .nonPersistent()
  cfg.userContentController.addUserScript(WKUserScript(source:"""
    window.__times={};
    window.__m=key=>{__times[key]=performance.now()};
    window.__startHook=(name,arr,...handlers)=>{for(const fn of handlers)fn.__src=name;return arr.push(...handlers)};
    __m('start');
    window.ipc={postMessage:raw=>{if(JSON.parse(raw).op==='ready')__m('ready')}};
    document.addEventListener('DOMContentLoaded',()=>__m('dom'));
    window.addEventListener('load',()=>__m('load'));
   """, injectionTime:.atDocumentStart,forMainFrameOnly:true))
  web=WKWebView(frame:NSMakeRect(0,0,1040,800),configuration:cfg)
  super.init()
  timings["webview"]=since()
 }
 func start(){
  web.navigationDelegate=self
  let path=URL(fileURLWithPath:CommandLine.arguments[1]).absoluteURL
  web.loadFileURL(path,allowingReadAccessTo:path)
  timings["navigate"]=since()
  DispatchQueue.main.asyncAfter(deadline:.now()+20){exit(2)}
 }
 func webView(_ w:WKWebView,didFinish nav:WKNavigation!) {
  timings["didFinish"]=since()
  w.callAsyncJavaScript(#"""
   for(let i=0;i<800&&!document.body.dataset.ready;i++)await new Promise(r=>setTimeout(r,6));
   if(!document.body.dataset.ready)throw Error('cannot activate');
   __m('observed');
   const check=()=>{
    const field=active?.field;
    if(!field||field.readOnly||field.disabled)throw Error('no interactive field');
    const rect=field.getBoundingClientRect();
    if(!rect.width||!rect.height)throw Error('layout failure');
   };
   check();
   __m('blankLaidOut');
   const paged=shape.startsWith('page-');
   const part=shape==='page-line'?'首段 **示例** 与中文输入响应。👩🏽‍💻 ':'首段 **示例** 与中文输入响应。\n\n';
   const n=new TextEncoder().encode(part).length;
   const raw=paged?part.repeat(Math.floor(65536/n))+'x'.repeat(65536%n):
     '首段\n\n'+'Hello 12345678\n\n'.repeat(shape==='dense'?65535:2);
   const note={type:'opened',name:'synthetic.md',documentId:1,text:raw,size:new TextEncoder().encode(raw).length};
   if(paged)Object.assign(note,{size:100*1048576,large:true,page:0,offset:0,next:65536});
   __m('receive');
   rillNative(note);
   __m('opened');
   document.getElementById('paper').getBoundingClientRect();
   __m('laidOut');
   draw(0);
   check();
   __m('active');
   const field=active.field;field.setRangeText('甲',0,0,'end');
   field.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:'甲'}));
   check();
   if(!dirty||!state.text.startsWith('甲首段')||paged&&(!state.large||pageEdits.size!==1))throw Error('input lost');
   __m('input');
   return JSON.stringify({hidden:document.hidden,clock:__times,bytes:new TextEncoder().encode(raw).byteLength});
   """#,arguments:["shape":CommandLine.arguments[2]],in:nil,in:.page) { [self] response in
   timings["done"]=since()
   guard case .success(let s)=response,let text=s as? String,let data=text.data(using:.utf8) else {print(response);exit(1)}
   let parsed=try! JSONSerialization.jsonObject(with:data)
   FileHandle.standardOutput.write(try! JSONSerialization.data(withJSONObject:["sample":parsed,"host":timings]))
   exit(0)
  }
 }
}
let app=NSApplication.shared
app.setActivationPolicy(.prohibited)
let probe=Probe()
probe.start()
app.run()
