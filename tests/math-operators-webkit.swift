// Run with swift tests/math-operators-webkit.swift after bash build.sh --preview.
// Uses a windowless WKWebView, the actual editor and its bundled Latin Modern Math.
import AppKit
import WebKit

@MainActor
final class MathProbe: NSObject, WKNavigationDelegate {
    let view = WKWebView(frame: NSRect(x: 0, y: 0, width: 960, height: 780))
    func run(_ path: String) {
        view.navigationDelegate = self
        let file = URL(fileURLWithPath: path)
        view.loadFileURL(file, allowingReadAccessTo: file)
        DispatchQueue.main.asyncAfter(deadline: .now() + 20) { exit(2) }
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        webView.callAsyncJavaScript(#"""
        while (!document.body.dataset.ready) await new Promise(done=>setTimeout(done,40));
        const source=[
          '\\left\\langle x,y\\right\\rangle=\\mathbf{u}\\cdot\\mathbf{v}',
          '\\left\\langle\\frac{a}{b},y\\right\\rangle',
          '\\overbrace{a+b+c}^{n=3}=\\underbrace{d+e+f}_{k=3}',
          '\\sqrt[3]{1+\\sqrt[4]{\\frac{x}{y}}}+\\sqrt[12]{z}',
          '\\widetilde{a+b+c}+\\utilde{a+b}+\\widecheck{xy}',
          'a\\sqrt{x}b+\\sqrt{2}+\\sqrt{\\alpha}+\\sqrt{\\beta}',
          '\\sum_{\\substack{1\\le i\\le n\\\\1\\le j\\le m}}a_{ij}',
          'a\\sqrt[3]{x}b+a\\sqrt[n]{x}b',
          '\\sqrt{x}+\\sqrt{y}',
          'a\\sqrt[3]{\\begin{matrix}1&2\\\\3&4\\end{matrix}}b',
          '\\sqrt[3]{1+\\sqrt[4]{\\frac{x}{y}}}',
          '\\sqrt{1+\\sqrt{1+\\sqrt{x}}}',
          '\\sqrt[n^2]{z}',
          '\\sqrt[12]{z}',
          '\\widetilde{x}',
          '\\begin{alignedat}{2}x&=1&z&=a\\\\aa&=b&z&=2\\end{alignedat}',
          '\\begin{aligned}x&=1\\\\[6pt]y&=2\\end{aligned}',
          '\\begin{aligned}x&=a\\\\y&=b\\\\z&=c\\\\u&=d\\end{aligned}',
          '\\left(\\frac ab\\right)^2+\\binom{m}k',
          '\\binom nk',
          '\\tbinom nk',
          '\\left(\\frac ab\\right)',
          '\\sqrt[n+1]{x+y}',
          '\\sqrt[2n+1]{x}',
          '\\sqrt[3]{a+b}+\\sqrt[5]{\\frac{1}{2}}',
          '\\iint_D f(x,y)\\,\\mathrm{d}x\\,\\mathrm{d}y',
          '\\iiint_D',
          '\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}',
          '\\int_0^\\infty e^{-x^2}\\,dx',
          '\\sqrt[3]{x^3}',
          '\\sqrt[n]{x^n}',
          'x_{1,2}=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}',
          '\\frac{1}{\\sqrt{b^2-4ac}}',
          'x_{\\textnormal{avg}}',
          'x_{\\text{max}}',
          '\\textnormal{if }x>0',
          'x<0',
          '\\begin{pmatrix*}[r]1&22\\\\333&4\\end{pmatrix*}',
          '\\begin{bmatrix*}[l]1&22\\\\333&4\\end{bmatrix*}',
          '\\begin{Bmatrix}1&22\\\\333&4\\end{Bmatrix}',
          'x_{\\mbox{max}}+x_{\\textnormal{max}}',
          'x_{\\mbox{avg}}',
          'x_{\\mbox{min}}',
          'x_{\\mbox{right}}',
          '\\left|\\frac ab\\right|',
          '\\left|\\frac xy\\right|',
          '\\left\\langle\\int f(x)\\,dx,y\\right\\rangle',
          '\\widetilde{ABC}',
          '\\widetilde{XYZ}',
          '\\widetilde{a+b+c}',
          '\\widetilde{x-y-z}',
          '\\begin{bmatrix*}[l]1&22\\\\[4pt]333&4\\end{bmatrix*}',
          '\\begin{pmatrix}1&22\\\\[1pt]333&4\\end{pmatrix}',
          '\\begin{bmatrix}1&22\\\\[1em]333&4\\end{bmatrix}',
          '\\widetilde{xy}',
          '\\widetilde{abc}',
          '\\widetilde{mmm}',
          '\\lim_{x\\to0}\\frac{\\sin x}{x}=1',
          '\\lim_{x\\to\\infty}x',
          '\\sum_{\\substack{i\\in I\\\\j\\in J}}^{\\substack{m+n\\\\k+\\ell}}c_{ij}',
          '\\sum_{\\substack{i=1\\\\j>i}}a_{ij}',
          '\\max_{x\\ge0} f(x)',
          '\\min_{x\\le0} f(x)',
          '\\sup_{x\\ge0}x',
          '\\inf_{x\\ge0}x',
          '\\sum_{k=1}^{n} k^2=\\frac{n(n+1)(2n+1)}{6}',
          '\\sum_{k=1}^{n}',
          '\\prod_{i=1}^{n} i',
          '\\lim_{n\\to\\infty}\\left(1+\\frac{1}{n}\\right)^n=e',
          '\\left(1+\\frac{1}{n}\\right)',
          '\\lim_{n\\to\\infty}\\left(1+\\frac{r}{n}\\right)^n'
        ].map(body=>'$$'+body+'$$').join('\n\n');
        loadFile({name:'Math.md',text:source});
        const rect=e=>e.getBoundingClientRect();
        const [simple,tall,braces,roots,wide,short,limits,indexed,pair,array]=document.querySelectorAll('#paper math');
        if(!braces)throw Error('Missing formula');
        rect(simple);
        await document.fonts.ready;
        const em=parseFloat(getComputedStyle(simple).fontSize);
        const gap=rect(simple.querySelector('mi')).left-rect(simple.querySelector('mo')).right;
        const width=(rect(simple.lastElementChild).right-rect(simple.firstElementChild).left)/em;
        if(Math.abs(gap)>1||Math.abs(width/5.637242-1)>.07)
          throw Error('Unexpected inner product width or gap '+[width,gap]);
        if(rect(tall.querySelector('mo')).height<.93*rect(tall.querySelector('mfrac')).height)
          throw Error('Clipped tall fence');
        const marks=[...braces.querySelectorAll('.rm-brace')];
        if(marks.length!==2)throw Error('Missing braces');
        for(const mark of marks){
          const outline=mark.querySelector('mtext');
          const custom=getComputedStyle(outline).clipPath!=='none';
          const box=rect(custom?outline:mark.querySelector('mo')),base=rect(mark.previousElementSibling);
          const upper=mark.textContent==='⏞';
          if(custom&&((upper?base.top-box.bottom:box.top-base.bottom)<0||
             Math.abs(box.width-Math.max(base.width,em*1.8))>1))
            throw Error('Misplaced painted brace');
          // Older WebKit can choose the next wider native glyph.
          if(box.left-base.left>1||base.right-box.right>1||
              Math.abs(box.left+box.right-base.left-base.right)>2)
            throw Error('Brace clips its base '+[box.width,base.width,box.left,base.left]);
        }
        const degrees=[...roots.querySelectorAll('.rm-degree')];
        if(degrees.map(d=>d.textContent).join('')!=='43')throw Error('Wrong root indices');
        for(const label of degrees){
          const degree=rect(label),radical=rect(label.parentElement),inside=rect(label.previousElementSibling);
          if(degree.right>=inside.left||degree.bottom>=radical.top+radical.height*.65||
             degree.left<=radical.left)throw Error('Root degree misplaced');
        }
        const accents=[...wide.querySelectorAll('.rm-wide > mtext')];
        if(accents.length!==3)throw Error('Missing accents');
        for(const stroke of accents){
          const mark=rect(stroke),base=rect(stroke.parentElement.previousElementSibling);
          const under=stroke.closest('munder');
          const width=!under&&stroke.parentElement.classList.contains('rm-wave')?2.333*em:base.width;
          if(Math.abs(mark.width-width)>1||Math.abs(mark.left+mark.right-base.left-base.right)>1||
             (under ? mark.top<base.bottom : mark.bottom>base.top)||getComputedStyle(stroke).clipPath==='none')
            throw Error('Accent misses or overlaps its base');
        }
        if(dirty||state.text!==source)throw Error('Source changed');
        // The overall height alone misses radicals sitting several pt too low.
        const dimensions=(m,w,h,d,limits=[.2,1.35,1.35,.2])=>{
          const marker=document.createElementNS(m.namespaceURI,'mspace');
          m.append(marker);
          // System WebKit rounds the ascent of each nested MathML box to
          // whole CSS pixels. Check widths and total height independently.
          for(const px of [16,18,24,32,48]){
            m.style.cssText='display:inline;display:inline math;font-size:'+px+'px;padding:0;overflow:visible';
            const box=rect(m),y=rect(marker).top;
            const measured=[box.width,y-box.top,box.bottom-y,box.height];
            if(measured.some((v,i)=>Math.abs(v-[w,h,d,h+d][i]*px/10)>limits[i]))
              throw Error('Different TeX metrics '+JSON.stringify({w,h,d,px,measured}));
          }
          marker.remove();
        };
        const formulas=document.querySelectorAll('#paper math');
        dimensions(formulas[10],46.58769,18.6098,11.79047);
        dimensions(formulas[11],68.49297,17.76738,6.63283);
        // The superscript can extend above a short radical and determine
        // total height itself. Allow its one additional rounding step.
        dimensions(formulas[12],18.95277,9.18913,1.90904,[.35,1.05,.75,.85]);
        dimensions(formulas[13],17.45161,8.49092,1.90904,[.35,.75,.75,.2]);
        const script=formulas[12].querySelector('mroot > msup > mn');
        if(parseFloat(getComputedStyle(script).fontSize)!==24)throw Error('Index exponent too small');
        dimensions(formulas[14],5.71527,7.22223,0,[.2,.75,.75,1]);
        dimensions(formulas[15],52.61443,16,11,[2.2,1,1,.25]);
        dimensions(formulas[16],24.04851,19,14,[.2,1,1,.25]);
        dimensions(formulas[17],24.34369,31,26,[.2,1,1,.25]);
        // The two pairs in formula 18 have different optical heights.
        dimensions(formulas[18],59.84103,14.5001,9.50012,[2.3,1,1.1,.5]);
        dimensions(formulas[19],20.72464,14.5001,9.50012,[.2,1,1.1,.5]);
        dimensions(formulas[20],14.11005,8.50005,3.50006,[.2,1,1,.25]);
        dimensions(formulas[21],19.63034,11.50008,6.85951,[.2,1.4,1.4,.7]);
        dimensions(formulas[22],41.70045,8.2826,2.11737,[.35,1.45,1.45,.2]);
        dimensions(formulas[23],27.61955,8.49092,1.90904,[.2,.85,.85,.2]);
        dimensions(formulas[24],61.00545,16.51328,7.88693,[.2,1.35,1.35,.2]);
        dimensions(formulas[25],75.73534,13.61122,9.11122,[3.5,1,1,.95]);
        dimensions(formulas[26],26.14287,13.61122,9.11122,[.28,1,1,.95]);
        dimensions(formulas[27],82.10070,14.15291,9.94456,[.3,1.1,1.18,1.7]);
        dimensions(formulas[28],52.56949,14.15291,9.11122,[.35,1.1,1.38,1.75]);
        dimensions(formulas[29],19.15988,10.03815,.36182,[.14,1.2,1.2,.4]);
        dimensions(formulas[30],21.11824,9.28954,1.11043,[.2,1.35,1.35,.25]);
        dimensions(formulas[31],100.53409,15.89836,6.85951,[.32,1.35,1.35,1.5]);
        dimensions(formulas[32],46.34674,13.20952,9.29990,[.32,1.8,1.35,1.5]);
        dimensions(formulas[33],18.17366,4.30554,2.86108,[.25,.75,.85,.86]);
        dimensions(formulas[34],20.97229,4.30554,1.49998,[.28,.75,.85,1.1]);
        dimensions(formulas[35],33.2152,6.94444,.39098,[.1,1.1,.85,1.28]);
        dimensions(formulas[36],24.04851,6.44444,.39098,[.1,1.1,.85,1.28]);
        dimensions(formulas[37],49.72237,14.5001,9.50012,[.22,.85,.85,.42]);
        dimensions(formulas[38],45.55568,14.5001,9.50012,[.22,.85,.85,.42]);
        dimensions(formulas[39],50.00010,14.5001,9.50012,[.22,.85,.85,.42]);
        dimensions(formulas[40],58.02087,5.83333,1.49998,[.38,.95,.75,1.3]);
        dimensions(formulas[41],21.21532,4.30554,3.44443,[1.85,.99,.65,1.5]);
        dimensions(formulas[42],22.88199,4.30554,3.23416,[.48,.99,.85,1.5]);
        dimensions(formulas[43],27.07643,4.30554,5.44446,[1.85,.99,1.55,1.9]);
        dimensions(formulas[44],14.35254,11.50009,6.85951,[.2,1.05,1.15,1.5]);
        dimensions(formulas[45],14.78192,14.50012,9.50012,[.36,1.05,1.15,.5]);
        dimensions(formulas[46],68.42477,14.5001,9.50012,[7.6,1,1,.5]);
        dimensions(formulas[47],23.44931,11.20366,0,[.12,.7,.98,1.05]);
        dimensions(formulas[48],24.63889,11.20366,0,[.12,1.25,.98,1.25]);
        dimensions(formulas[49],38.34938,11.31479,.83333,[.12,.55,.68,.65]);
        dimensions(formulas[50],40.51144,10.20367,1.94444,[.12,.55,.68,.72]);
        dimensions(formulas[51],46.6668,17.50014,12.50015,[.12,.6,.6,.18]);
        dimensions(formulas[52],49.72237,15,10,[.12,1.1,1.1,1.05]);
        dimensions(formulas[53],48.33345,20.50017,15.50017,[.12,.7,.7,.18]);
        dimensions(formulas[54],10.97687,7.5,1.94444,[.1,.55,1,1]);
        dimensions(formulas[55],13.9051,10.1389,0,[.1,.75,.6,.25]);
        dimensions(formulas[56],26.34041,8.99998,0,[.1,.92,.92,.25]);
        dimensions(formulas[57],58.55266,13.44366,7.17776,[.2,1,.12,1]);
        dimensions(formulas[58],27.86111,6.94444,7,[.2,1,.12,1]);
        dimensions(formulas[61],39.74313,7.5,8.76321,[.18,1,.13,1]);
        dimensions(formulas[62],37.79868,7.5,8.76321,[.18,1,.13,1]);
        dimensions(formulas[63],22.43748,4.30554,10.70766,[.18,1,.13,1]);
        dimensions(formulas[64],22.15277,6.94444,8.76321,[.18,1,.13,1]);
        dimensions(formulas[65],114.959,16.51393,13.02782,[4.5,1,1,.2]);
        dimensions(formulas[66],14.54521,16.51393,13.02782,[.15,1,1,.2]);
        dimensions(formulas[67],18.06609,16.51393,12.79865,[.25,1,1,.2]);
        dimensions(formulas[68],86.33405,15.0418,9.50012,[1.65,1.15,1,1.6]);
        dimensions(formulas[69],40.34679,14.5001,9.50012,[.18,1,1,.55]);
        dimensions(formulas[70],65.56673,12.04176,7,[1.65,1.25,1,1.65]);
        // WebKit can place adjacent tables beside a large operator.
        // Compare all three boxes, including the gap before the body.
        for(const px of [16,24,32,48]){
          for(const [m,expected] of [[formulas[59],31.2154],[formulas[60],28.43983]]){
            m.style.cssText='display:inline;display:inline math;font-size:'+px+'px;padding:0;overflow:visible';
            const op=rect(m.querySelector('mo'));
            const [lower,upper]=[...m.querySelectorAll('mtable')].map(rect);
            const aligned=box=>Math.abs(box.left+box.right-op.left-op.right)<1;
            if((m===formulas[59]&&(!upper||upper.bottom>op.top||!aligned(upper)))||
               lower.top<op.bottom||!aligned(lower)||Math.abs(rect(m).width/px*10-expected)>.55)
              throw Error('Displaced multiline limit at '+px+'px');
          }
        }
        for(const m of [formulas[47],formulas[48]]){
          const mark=rect(m.querySelector('.rm-wave > mtext'));
          const body=rect(m.querySelector('mover > mrow'));
          if(Math.abs(mark.width/48-2.333)>.01||Math.abs(mark.height/48-.221)>.01||
             Math.abs(mark.left+mark.right-body.left-body.right)>.25||body.top-mark.bottom<6)
            throw Error('Capital run has the wrong tilde variant or placement');
        }
        const rounds=[...formulas[18].querySelectorAll('mo.rm-round')].map(e=>rect(e).height);
        if(rounds.length!==4||Math.abs(rounds[0]-rounds[1])>.1||Math.abs(rounds[2]-rounds[3])>.1||
           Math.abs(rounds[0]/48-1.8)>.03||Math.abs(rounds[2]/48-2.4)>.03)
          throw Error('Incorrect display parenthesis sizes '+rounds);
        const signs=[...formulas[15].querySelectorAll('mo')].map(e=>rect(e));
        if(signs.length!==4||Math.abs(signs[1].top-signs[0].top)>.25||
           Math.abs(signs[3].top-signs[2].top)>.25||Math.abs(signs[2].top-signs[0].top-72)>.35)
          throw Error('Columns in an aligned row do not share the TeX baseline');
        const wave=rect(formulas[14].querySelector('.rm-short-wave > mtext'));
        const base=rect(formulas[14].querySelector('mi'));
        if(Math.abs(wave.width/48-.555)>.01||Math.abs(wave.height/48-.114)>.01||base.top-wave.bottom<5)
          throw Error('Single-variable accent ink has the wrong size or spacing');
        const compact=[...short.querySelectorAll('msqrt > .rm-short-root')];
        if(compact.length!==3)throw Error('Incorrect compact root set');
        for(const token of compact){
          const radical=rect(token.parentElement),letter=rect(token);
          if(Math.abs(radical.right-letter.right)>1||Math.abs((letter.left-radical.left)/em-.833)>.02)
            throw Error('Changed native WebKit radical width');
        }
        const indices=[...indexed.querySelectorAll('mroot')];
        if(indices.length!==2)throw Error('Missing indexed roots');
        for(const [i,r] of indices.entries()){
          const start=rect(r.previousElementSibling).right,end=rect(r.nextElementSibling).left;
          const index=rect(r.lastElementChild),base=rect(r.firstElementChild);
          if(Math.abs((end-start)/em-[1.467375,1.567491][i])>.01||
             Math.abs((index.left-start)/em-5/18)>.01||Math.abs(base.right-end)>.5)
            throw Error('Unexpected root spacing '+[i,(end-start)/em,(index.left-start)/em]);
        }
        const [rx,ry]=pair.querySelectorAll('msqrt');
        const level=(rect(ry).top-rect(rx).top)/em;
        if(Math.abs(level-.09722)>.05)throw Error('Radical levels for x and y '+level);
        const sign=array.querySelector('mroot'),inside=rect(sign.querySelector('mtable'));
        const advance=(rect(sign.nextElementSibling).left-rect(sign.previousElementSibling).right)/em;
        if(Math.abs(advance-3.062517)>.02||Math.abs(inside.height/em-2.4)>.12||
           Math.abs(inside.width/em-2)>.02||Math.abs(rect(sign).height/em-3.04)>.03)
          throw Error('Matrix root measures '+[advance,inside.width/em,inside.height/em,rect(sign).height/em]);
        const table=limits.querySelector('munder > mtable');
        const shift=e=>rect(e).x+rect(e).width/2;
        const stackWidth=(rect(limits.lastElementChild).right-rect(limits.firstElementChild).left)/em;
        if(table.children.length!==2||Math.abs(shift(table)-shift(table.previousElementSibling))>1||
           Math.abs(stackWidth/4.12912-1)>.08)
          throw Error('Off-center or incorrectly sized multi-line sum '+stackWidth);
        return JSON.stringify({width,gap,braces:marks.length,roots:degrees.length,accents:accents.length,compact:compact.length,stackWidth});
        """#,arguments:[:],in:nil,in:.page){ result in
            switch result {
            case .success(let value): print("WebKit MathML operators OK",value);exit(0)
            case .failure(let error): print((error as NSError).userInfo);exit(1)
            }
        }
    }
}
MainActor.assumeIsolated {
    _ = NSApplication.shared
    let probe = MathProbe()
    probe.run(CommandLine.arguments.dropFirst().first ?? "target/preview/index.html")
    withExtendedLifetime(probe){ RunLoop.main.run() }
}
