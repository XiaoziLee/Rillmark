// Run after bash build.sh --preview with swift tests/export-image-webkit.swift.
// The system WebView must support drawing local foreignObject content into
// an origin-clean canvas. Exercise that path with no visible window or disk save.
import AppKit
import WebKit

@MainActor
final class ImageProbe: NSObject, WKNavigationDelegate {
    let view = WKWebView(frame: NSRect(x: 0, y: 0, width: 1024, height: 880))
    func run(_ path: String) {
        view.navigationDelegate = self
        let script = WKUserScript(source: """
        window.ipc={postMessage(raw) {
          const req=JSON.parse(raw);
          if (req.op==='exportImage') window.imagePacket=req;
        }};
        """, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        view.configuration.userContentController.addUserScript(script)
        let file=URL(fileURLWithPath:path)
        view.loadFileURL(file,allowingReadAccessTo:file)
        DispatchQueue.main.asyncAfter(deadline: .now()+18) {
            print("Timeout waiting for document image")
            exit(2)
        }
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        webView.callAsyncJavaScript("""
        const wait=async test=>{
          for(let i=0;i<100;i++){
            if(test()) return;
            await new Promise(r=>setTimeout(r,30));
          }
          throw Error(document.querySelector('#toast')?.textContent||'Timed out');
        };
        await wait(()=>document.body.dataset.ready);
        const canvas=document.createElement('canvas');
        canvas.width=canvas.height=40;
        const ctx=canvas.getContext('2d');
        ctx.fillStyle='red';ctx.fillRect(0,0,40,40);
        window.rillNative({type:'opened',documentId:42,name:'示例.md',
          text:'# 标题\\n\\n未保存的中文\\n\\n![图片]('+canvas.toDataURL()+')\\n\\n$$\\nx=2\\n$$'});
        const sizes=[];
        for (const format of ['png','jpeg']) {
          window.imagePacket=null;
          document.querySelector('#export').click();
          document.querySelector('#export-image').click();
          const form=document.querySelector('#image-settings[open] form');
          form.elements.format.value=format;
          form.elements.scale.value=format==='png'?1:2;
          form.requestSubmit();
          await wait(()=>window.imagePacket);
          const img=new Image();
          img.src='data:image/'+format+';base64,'+window.imagePacket.data;
          await img.decode();
          const w=canvas.width=img.width,h=canvas.height=img.height;
          ctx.drawImage(img,0,0);
          const pixels=ctx.getImageData(0,0,w,h).data;
          let red=0,ink=0;
          for(let i=0;i<pixels.length;i+=4){
            if(pixels[i]>215&&pixels[i+1]<30&&pixels[i+2]<30) red++;
            if(pixels[i]<110&&pixels[i+1]<110) ink++;
          }
          sizes.push([w,h]);
          if(red<1200||ink<400||window.imagePacket.documentId!==42)
            throw Error('Missing image or text: '+[w,h,red,ink]);
        }
        if(sizes[0][0]!==800||sizes[1][0]!==1600||sizes[0][1]*2!==sizes[1][1])
          throw Error('Wrong image sizes: '+sizes);
        return JSON.stringify(sizes);
        """, arguments: [:], in: nil, in: .page) { result in
            switch result {
            case .success(let value):
                print("WebKit PNG and JPEG verified", value)
                exit(0)
            case .failure(let error):
                print((error as NSError).userInfo)
                exit(1)
            }
        }
    }
}
MainActor.assumeIsolated {
    _ = NSApplication.shared
    let probe = ImageProbe()
    probe.run(CommandLine.arguments.dropFirst().first ?? "target/preview/index.html")
    withExtendedLifetime(probe) { RunLoop.main.run() }
}
