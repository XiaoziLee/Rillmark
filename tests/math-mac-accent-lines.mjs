import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// TeX Live 2026 article 10pt, amsmath. \wd, \ht and \dp of an inline
// \hbox, in pt. Both \overline and \underline leave the advance alone.
const refs=[
  ['x',5.71527,6.30544,1.9999],['i',3.44513,8.59514,1.9999],
  ['W',10.83334,8.8332,1.9999],['AB',15.58682,8.8332,1.9999],
  ['g',5.12846,6.30544,3.94434],['z^2',9.57643,9.39989,1.9999],
  ['\\overline{x}',5.71527,8.30533,1.9999],['\\sqrt{2}',13.33337,11.07207,3.32768]
];
const cases=refs.flatMap(([expr,width,up,down])=>[
  {tex:'\\overline{'+expr+'}',width,height:up,over:true},
  {tex:'\\underline{'+expr+'}',width,height:down,over:false}
]);
const text=cases.map(({tex})=>'$'+tex+'$').join('，')+'。';
for(const scale of [1,2])await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(raw){
    const msg=JSON.parse(raw);if(msg.op==='exportHtml')window.output=msg.html;
  }}});
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(text=>{state.inline=true;loadFile({name:'记号.md',text})},text);
  await p.evaluate(async()=>{paper.offsetHeight;await document.fonts.ready});
  assert.equal(await q('#paper math').count(),cases.length);
  await q('#paper math').first().click();
  const at=text.indexOf(cases[0].tex);
  assert.deepEqual(await f.evaluate(el=>[el.selectionStart,el.selectionEnd,dirty]),[at,at+cases[0].tex.length,false]);
  await k.type('n');await k.press('Meta+z');await k.press('Escape');
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  await k.press('Meta+Shift+e');await q('#export-html').click();
  await p.waitForFunction(()=>!!window.output);
  assert.equal(await p.evaluate(()=>new DOMParser().parseFromString(output,'text/html')
    .querySelectorAll('mo.rm-accent-line[stretchy=true][lspace="0"][rspace="0"]').length),18);
  if(process.env.RILLMARK_ENGINE!=='webkit')return;
  const boxes=await q('#paper math').evaluateAll(async ms=>{
    const grid=document.createElement('div');
    grid.style.cssText='position:fixed;inset:0;z-index:10000;background:white;color:black;overflow:hidden';
    const items=[];
    for(const [i,px] of [16,19.08,24,36].entries())for(const [j,model] of ms.entries()){
      const cell=document.createElement('div'),math=model.cloneNode(true);
      cell.style.cssText='position:absolute;line-height:64px;left:'+(12+j%8*104)+'px;top:'+(i*200+Math.floor(j/8)*93+j/8)+'px';
      math.style.cssText='font-size:'+px+'px;overflow:visible';
      math.append(document.createElementNS(math.namespaceURI,'mspace'));
      cell.append(math);grid.append(cell);items.push({j,px,math});
    }
    document.body.append(grid);grid.offsetHeight;await document.fonts.ready;
    return items.map(({j,px,math})=>{
      const base=math.firstElementChild.firstElementChild;
      const box=math.firstElementChild.getBoundingClientRect(),y=math.lastElementChild.getBoundingClientRect().top;
      const over=math.firstElementChild.localName==='mover';
      return {j,px,x:box.left,w:box.width,y:over?box.top:box.bottom,base:base.getBoundingClientRect().width+parseFloat(getComputedStyle(base).marginRight),
        height:over?y-box.top:box.bottom-y};
    });
  });
  assert.equal(boxes.length,64);
  for(const box of boxes){
    const {px,j,w,base,height}=box,item=cases[j],why=JSON.stringify({scale,box,item});
    assert.ok(Math.abs(w-base)<.06,why);
    assert.ok(Math.abs(w*10/px-item.width)<(item.tex.includes('z^2')?1:.25),why);
    assert.ok(Math.abs(height*10/px-item.height)<.65,why);
  }
  // Test the actual rule and the white space before the next stroke.
  const shot=await p.screenshot({animations:'disabled',caret:'hide'});
  const issues=await p.evaluate(async({url,boxes})=>{
    const image=new Image();image.src=url;await image.decode();
    const c=document.createElement('canvas');c.width=image.width;c.height=image.height;
    const ctx=c.getContext('2d');ctx.drawImage(image,0,0);
    const d=devicePixelRatio,bad=[];
    for(const {x,y,w,j,px} of boxes){
      const left=Math.ceil(d*x),right=Math.floor(d*(x+w)),width=right-left;
      const pixels=ctx.getImageData(left,Math.round(y*d)-6,width,12);
      const rows=[];
      for(let row=0;row<12;row++){
        let n=0;
        for(let col=0;col<width;col++)if(pixels.data[(row*width+col)*4]<215)n++;
        rows.push(n/width);
      }
      if(j%2)rows.reverse();
      const line=rows.findLastIndex((n,i)=>i>=4&&i<=8&&n>=.8);
      if(line<0||!rows.slice(line+1,line+4).includes(0))bad.push({j,px,rows});
    }
    return bad;
  },{url:'data:image/png;base64,'+shot.toString('base64'),boxes});
  assert.deepEqual(issues,[]);
},{width:850,height:800,deviceScaleFactor:scale});
console.log('Overlines and underlines preserve source selection, history, exported MathML and TeX-sized Mac rules');
