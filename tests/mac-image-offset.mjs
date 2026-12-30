import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const picture='![潮水](./潮水.png)';
  for(const [prefix,markup,word,missing=false,notes=''] of [
    ['上游',picture,'潮水'],['### ',picture,'潮水'],['> ',picture,'潮水'],
    ['- [x] ',picture,'潮水'],['- 早晨\n- ',picture,'潮水',true],
    [':smile: 早晨 ',picture,'潮水'],['早晨 $x$ ',picture,'潮水'],
    ['潮水 '+picture+' 和 ',picture,'潮水'],
    ['🌙 ','![湾](./潮水.png "说明")','潮水.png'],
    ['🌙 ','![湾](./海.png "潮水")','潮水',true],
    ['上游','![潮水][sea]','潮水',false,'\n\n[sea]: ./海.png'],
  ]){
    const text=prefix+markup+word+notes;
    const expected=prefix.length+markup.length+1;
    const hit=await p.evaluate(async({text,missing})=>{
      sent.length=0;
      loadFile({name:'Sea.md',text});
      const c=document.createElement('canvas');c.width=30;c.height=22;
      for(const m of sent)if(m.op==='image')receiveImage(m.path,missing?null:c.toDataURL());
      const block=blocks[0],img=[...block.node.querySelectorAll('img,.image-missing')].at(-1);
      if(!missing)await img.decode();
      await document.fonts.ready;
      const node=img.nextSibling;
      const r=document.createRange();
      r.setStart(node,1);r.collapse(true);
      const box=r.getBoundingClientRect();
      return [sourceOffset(block,node,1),box.left,box.top+box.height/2];
    },{text,missing});
    assert.equal(hit[0],expected,text);
    await p.mouse.click(hit[1],hit[2]);
    assert.equal(await f.evaluate(el=>active.start+el.selectionStart),expected,text);
    await k.insertText('新');
    assert.equal(await p.evaluate(()=>serialized()),text.slice(0,expected)+'新'+text.slice(expected),text);
    await k.press('Meta+z');
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  }
});
console.log('Mac text clicks after repeated, missing and reference images skip alt text, titles and filenames');
