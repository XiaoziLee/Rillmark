import {test,browserType} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// TeX Live 2026, 10pt article with amsmath. Measure height in pt with
// \setbox0=\hbox{$\displaystyle\vec{v}$} and \the\ht0, then repeat for A.
const marks=['vec','dot','ddot','hat','tilde','check','acute','grave','breve'];
const lower=[7.14444,6.67859,6.67859,6.94444,6.67859,6.28473,6.94444,6.94444,6.94444];
const upper=[9.67221,9.20636,9.20636,9.47221,9.20636,8.81250,9.47221,9.47221,9.47221];
const symbols=['v','r','x','a','p','A','b','\\theta','\\omega','1'];
const text=marks.map(m=>'$$'+symbols.map(s=>'\\'+m+'{'+s+'}').join('+')+'$$').join('\n\n')+
  '\n\n速度 $\\vec{v}=\\dot{r}\\hat{r}$ 和 $a_{\\hat{x}}^{\\dot{y}}$';

await test(async(p,k,f,q)=>{
  await q('#inline').click();
  await p.evaluate(text=>loadFile({name:'速度.md',text}),text);
  async function verify(target){
    const items=target.locator('mover.rm-fixed-mark');
    assert.equal(await items.count(),95);
    assert.equal(await target.locator('mover.rm-fixed-mark > mo').count(),95);
    assert.equal(await target.locator('msubsup mover.rm-fixed-mark').count(),2);
    if(browserType.name()!=='webkit')return;
    for(const size of [16,24,36,50]){
      const data=await items.evaluateAll(async(nodes,size)=>{
        const board=document.createElement('div');
        board.style.cssText='position:fixed;inset:0 auto auto 0;background:white;width:800px;height:765px;display:grid;grid-template-columns:repeat(10,80px);grid-auto-rows:85px;align-items:center;justify-items:center;z-index:5000';
        board.id='accent-board';
        for(const el of nodes.slice(0,90)){
          const math=document.createElementNS(el.namespaceURI,'math');
          math.style.cssText='color:black;display:math;math-style:normal;overflow:visible;font-size:'+size+'px';
          const accent=el.cloneNode(true);
          accent.firstElementChild.style.color='red';
          math.append(accent,document.createElementNS(el.namespaceURI,'mspace'));
          board.append(math);
        }
        document.body.append(board);board.getBoundingClientRect();await document.fonts.ready;
        return [...board.children].map(m=>{
          const box=m.getBoundingClientRect(),baseline=m.lastElementChild.getBoundingClientRect().top;
          return [(baseline-box.top)*10/size,box.width*10/size];
        });
      },size);
      const board=target.locator('#accent-board');
      for(let i=0;i<marks.length;i++)for(const [col,h,w] of [[0,lower[i],5.206],[5,upper[i],7.5]]){
        const [height,width]=data[i*10+col];
        assert.ok(Math.abs(h-height)<.39&&Math.abs(w-width)<.23,JSON.stringify({mark:marks[i],size,col,height,h,width,w}));
      }
      if(target===p){
        // The MathML box may have the correct dimensions even if a glyph
        // floats away or touches the letter. Inspect the actual painted rows.
        const png=await board.screenshot({scale:'css',animations:'disabled'});
        const gaps=await p.evaluate(async url=>{
          const im=new Image();im.src=url;await im.decode();
          const c=document.createElement('canvas');c.width=800;c.height=765;
          const ctx=c.getContext('2d');ctx.drawImage(im,0,0);
          return Array.from({length:90},(_,i)=>{
            const data=ctx.getImageData(i%10*80,Math.floor(i/10)*85,80,85).data;
            let top=85,bottom=-1;
            for(let y=0;y<85;y++)for(let x=0;x<80;x++){
              const a=4*(y*80+x);
              if(data[a]-data[a+1]>65)top=Math.min(top,y);
              if(Math.max(data[a],data[a+1],data[a+2])<195)bottom=y;
            }
            return top-bottom-1;
          });
        },'data:image/png;base64,'+png.toString('base64'));
        for(const [i,gap] of gaps.entries()){
          const mark=marks[Math.floor(i/10)],symbol=symbols[i%10];
          assert.ok(gap>=1&&gap<=Math.ceil(size*.17)+1,JSON.stringify({mark,symbol,gap,size}));
        }
        console.log(size+'px: '+gaps.length+' accents, clear rows '+Math.min(...gaps)+'–'+Math.max(...gaps));
      }
      await board.evaluate(el=>el.remove());
    }
  }
  await verify(p);
  const downloading=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await downloading).path(),'utf8');
  const copy=await p.context().browser().newPage();
  try{
    await copy.setContent(html);await copy.emulateMedia({media:'print'});await verify(copy);
  }finally{await copy.close()}
  assert.equal(await p.evaluate(()=>serialized()),text);
},{width:900,height:830});
