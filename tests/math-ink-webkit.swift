// Run against the embedded editor with the actual system WebKit.
// Geometry cannot prove that WebKit painted a zero-height MathML child.
import AppKit
import WebKit

@MainActor
final class InkProbe: NSObject, WKNavigationDelegate {
    let view = WKWebView(frame: NSRect(x:0, y:0, width:1000, height:540))
    func run(_ path:String) {
        view.navigationDelegate = self
        let file = URL(fileURLWithPath:path)
        view.loadFileURL(file, allowingReadAccessTo:file)
        DispatchQueue.main.asyncAfter(deadline:.now()+45){ exit(2) }
    }
    func webView(_ webView:WKWebView, didFinish navigation:WKNavigation!) {
        webView.callAsyncJavaScript(#"""
          for(let i=0;i<400&&!document.body.dataset.ready;i++)await new Promise(done=>setTimeout(done,25));
          const cases=['\\sum_{i=1}^n','\\prod_{j=1}^N','\\int_0^1','\\frac{x^2}{y^2}','\\frac{a_i}{b_j}'];
          state.inline=true;
          loadFile({name:'公式.md',text:cases.map(tex=>'前 $'+tex+'$ 后').join('\n\n')});
          const formulas=Array.from(document.querySelectorAll('#paper p math'));
          if(formulas.length!==cases.length)throw Error('formula count '+formulas.length);
          const grid=document.createElement('div');
          grid.style.cssText='display:grid;position:fixed;inset:0;z-index:99999;background:white;grid-template:repeat(3,180px)/repeat(5,200px)';
          for(const size of [18,32,64]){
            for(const [i,math] of formulas.entries()){
              const cell=document.createElement('div'),copy=math.cloneNode(true);
              cell.style.cssText='display:grid;place-items:center;color:black';
              copy.style.cssText='color:black;font-size:'+size+'px';
              const limit=copy.querySelector('.rm-inline-series,.rm-inline-integral');
              const labels=limit ? Array.from(limit.firstElementChild.children).slice(1)
                : Array.from(copy.querySelectorAll('msup,msub'),node=>node.lastElementChild);
              if(labels.length!==2)throw Error('script count '+cases[i]+' '+labels.length);
              labels[0].style.color='rgb(230,0,0)';
              labels[1].style.color='rgb(0,0,230)';
              cell.append(copy);grid.append(cell);
            }
          }
          document.body.append(grid);grid.getBoundingClientRect();
          await document.fonts.ready;
          return true;
        """#,arguments:[:],in:nil,in:.page){ result in
            if case .failure(let error) = result { print((error as NSError).userInfo);exit(1) }
            DispatchQueue.main.asyncAfter(deadline:.now()+0.3) { self.check() }
        }
    }
    func check() {
        view.takeSnapshot(with:nil){ image,error in
            guard let image,let bytes=image.tiffRepresentation,
                  let bitmap=NSBitmapImageRep(data:bytes) else { print(String(describing:error));exit(1) }
            if CommandLine.arguments.count>2 {
                let url=URL(fileURLWithPath:CommandLine.arguments[2])
                do { try bitmap.representation(using:.png, properties:[:])!.write(to:url, options:.withoutOverwriting) }
                catch { print(error);exit(1) }
            }
            let w=bitmap.pixelsWide, h=bitmap.pixelsHigh
            guard w*540==h*1000 else { print("Unexpected snapshot size",w,h);exit(1) }
            var red=Array(repeating:0,count:15),blue=red
            for y in 0..<h {
                autoreleasepool {
                    for x in 0..<w {
                        guard let c=bitmap.colorAt(x:x,y:y)?.usingColorSpace(.sRGB) else {continue}
                        let k=(3*y/h)*5+5*x/w
                        if c.redComponent-max(c.greenComponent,c.blueComponent)>0.15 { red[k]+=1 }
                        if c.blueComponent-max(c.greenComponent,c.redComponent)>0.15 { blue[k]+=1 }
                    }
                }
            }
            print("System WebKit red and blue script pixels",red,blue)
            let missing=(0..<15).filter{min(red[$0],blue[$0])<2}
            if !missing.isEmpty { print("Unpainted math cells",missing);exit(1) }
            print("PASS 30 script samples at 18, 32 and 64 px")
            exit(0)
        }
    }
}
MainActor.assumeIsolated {
    _ = NSApplication.shared
    let probe=InkProbe()
    probe.run(CommandLine.arguments.dropFirst().first ?? "target/preview/index.html")
    withExtendedLifetime(probe){ RunLoop.main.run() }
}
