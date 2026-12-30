import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const load=(text,smart)=>p.evaluate(({text,smart})=>{
    syntaxFeatures.smart=smart;
    sent.length=0;loadFile({name:'Hills.md',text});
  },{text,smart});
  for(const [prefix,words,ending] of [
    ['','She said "Look" -- there... ',' $x$'],
    ['### ','"Hello" and -- go... ',' **hi**'],
    ['> ','🌊 "Hello" ',''],
    ['- [ ] ',"It isn't far... ",' $\\frac{1}{2}$'],
    ['','Here... ',' $\\frac{1}{2}$'],
    ['','Early --- late -- noon... ', ' \x60"---"\x60'],
    ['',':smile: "Blue" &amp; \\*water\\* -- ',' [log](a.md)']
  ]){
    const line=prefix+words+'远山'+ending;
    for(const smart of [true,false]){
      const text='\ufeff'+line+'\r\n\r\nNext.';
      await load(text,smart);
      const hit=await p.evaluate(()=>{
        const b=blocks[0],walk=document.createTreeWalker(b.node,NodeFilter.SHOW_TEXT);
        while(walk.nextNode()){
          const n=walk.currentNode,i=n.data.indexOf('远');
          if(i<0)continue;
          const range=new Range();range.setStart(n,i);range.setEnd(n,i+1);
          const r=range.getBoundingClientRect();
          return {point:[r.left+r.width*.18,r.top+r.height/2],
            offsets:[i,i+1].map(k=>sourceOffset(b,n,k))};
        }
      });
      const at=line.indexOf('远');
      assert.deepEqual(hit.offsets,[at,at+1],line);
      await p.mouse.click(...hit.point);
      assert.equal(await f.evaluate(el=>active.start+el.selectionStart),at,line);
      await k.insertText('望');
      const edited=text.replace('远','望远');
      assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[edited,true]);
      if(ending.includes('frac'))assert.equal(await q('.inline-sheet mfrac').count(),1);
      await k.press('Meta+z');
      assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
      await k.press('Meta+Shift+z');await k.press('Meta+s');
      assert.equal(await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1).text),edited);
    }
  }
});
console.log('Mac clicks after typeset quotes, dashes and ellipses retain exact spelling with display punctuation on and off');
