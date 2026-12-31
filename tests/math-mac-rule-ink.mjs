import assert from 'node:assert/strict';
import {test} from './browser.mjs';

for(const scale of [1,2])await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(data){
    const m=JSON.parse(data);if(m.op==='exportHtml')window.exported=m.html;
  }}});
  await p.reload();await q('body[data-ready]').waitFor();
  const expr='\\frac{f^{(n)}(0)}{n!}';
  const text='阶数 $'+expr+'$ 和 $'+expr+'$，组合 $\\binom{n}{2}$。';
  await p.evaluate(text=>{state.inline=true;loadFile({name:'阶数.md',text})},text);
  const settle=()=>p.evaluate(async()=>{
    await document.fonts.ready;
    for(let i=0;i<3;i++)await new Promise(r=>requestAnimationFrame(r));
  });
  const engine=process.env.RILLMARK_ENGINE;
  const reading=()=>q('#paper mfrac').evaluateAll(fs=>fs.map(n=>n.getAttribute('linethickness')));
  const normal=engine==='webkit'&&scale===1?'1px':null;
  await settle();assert.deepEqual(await reading(),[normal,normal,'0']);
  await q('#paper .rm-frac-power').nth(1).click();await settle();
  const at=text.lastIndexOf(expr);
  assert.deepEqual(await f.evaluate(el=>[el.selectionStart,el.selectionEnd,dirty]),[at,at+expr.length,false]);
  assert.equal(await q('.inline-preview mfrac').getAttribute('linethickness'),normal);
  await k.type('x');await k.press('Meta+z');await k.press('Escape');await settle();
  assert.deepEqual(await reading(),[normal,normal,'0']);
  await p.evaluate(()=>paper.style.setProperty('--document-scale','2'));
  await settle();assert.deepEqual(await reading(),[null,null,'0']);
  await p.evaluate(()=>paper.style.removeProperty('--document-scale'));
  await settle();assert.deepEqual(await reading(),[normal,normal,'0']);
  await p.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
  assert.deepEqual(await reading(),[null,null,'0']);
  await p.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
  await settle();assert.deepEqual(await reading(),[normal,normal,'0']);
  await k.press('Meta+Shift+e');await q('#export-html').click();
  await p.waitForFunction(()=>!!window.exported);
  const html=await p.evaluate(()=>window.exported.split('<body').at(-1));
  assert.match(html,/<mfrac>/);
  assert.doesNotMatch(html,/data-rm-rule|linethickness="[0-9.]+px"/);
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  if(engine!=='webkit')return;
  // Probe real-size ink, not just the MathML bounding box at a large size.
  // Move each row by eighths of a pixel to cover fractional baseline phase.
  await p.evaluate(()=>{
    const grid=document.createElement('div');grid.id='rule-grid';
    grid.style.cssText='position:fixed;inset:0;z-index:10000;background:white;color:black;overflow:hidden';
    const model=sourceMathHTML(paper.querySelector('math'));
    for(let i=0;i<15;i++)for(let j=0;j<8;j++){
      const tile=document.createElement('div');
      tile.style.cssText='position:absolute;top:'+(i*56+j/8)+'px;left:'+(j*125+10)+'px;line-height:46px';
      tile.innerHTML=model;
      tile.firstChild.style.cssText='font-size:'+(12+i)+'px;color:black';
      grid.append(tile);
    }
    document.body.append(grid);watchMacRules(grid);
  });
  await settle();
  const zones=await q('#rule-grid mfrac').evaluateAll(fs=>fs.map(f=>{
    const box=f.getBoundingClientRect(),a=f.firstElementChild.getBoundingClientRect(),b=f.lastElementChild.getBoundingClientRect();
    return [box.x,(a.bottom+b.top)/2,box.width];
  }));
  const shot=await p.screenshot({animations:'disabled',caret:'hide'});
  const missed=await p.evaluate(async({zones,url})=>{
    const img=new Image();img.src=url;await img.decode();
    const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
    const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
    const d=devicePixelRatio,missing=[];
    for(const [i,[x,y,w]] of zones.entries()){
      const pixels=ctx.getImageData(Math.ceil((x+3)*d),Math.floor(y*d-5),Math.floor((w-6)*d),11);
      let peak=0;
      for(let row=0;row<pixels.height;row++){
        let count=0;
        for(let col=0;col<pixels.width;col++)if(pixels.data[(row*pixels.width+col)*4]<211)count++;
        peak=Math.max(peak,count/pixels.width);
      }
      if(peak<.78)missing.push([12+Math.floor(i/8),i%8,peak]);
    }
    return missing;
  },{zones,url:'data:image/png;base64,'+shot.toString('base64')});
  assert.equal(zones.length,120);
  assert.deepEqual(missed,[]);
},{width:1010,height:852,deviceScaleFactor:scale});
console.log('Mac fractions survive zoom, duplicate selection, Undo, binomials, print and export'+
  (process.env.RILLMARK_ENGINE==='webkit'?' with ink at 240 screen positions':''));
