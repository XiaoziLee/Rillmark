import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const measure=()=>p.evaluate(async()=>{
    await document.fonts.ready;
    const alert=paper.querySelector('.markdown-alert');
    const title=alert.querySelector('.markdown-alert-title');
    const first=title.nextElementSibling;
    const rect=node=>node.getBoundingClientRect();
    return {title:rect(title).top,body:rect(first).top,left:rect(first).left,
      bottom:rect(alert).bottom,after:rect(paper.lastElementChild).top};
  });
  const same=(a,b)=>{
    for(const key of Object.keys(a))
      assert.ok(Math.abs(a[key]-b[key])<1,key+' moved from '+a[key]+' to '+b[key]);
  };
  for(const width of [950,420]){
    await p.setViewportSize({width,height:820});
    for(const gap of ['\n>\n','\n']){
      const text='Start\n\n> [!TIP]'+gap+'> Compare the ripples on both sides of the water by the willow tree.\n>\n> 下一段 🌙\n\nEnd';
      await p.evaluate(text=>loadFile({name:'River.md',text}),text);
      const before=await measure();
      await q('blockquote p:last-child').click();
      assert.equal(await q('.mac-structured .inline-caret').count(),1);
      same(before,await measure());
      await k.press('Escape');same(before,await measure());
      assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
    }
  }
});
console.log('Mac alert title, wrapped body and following paragraph stay still as editing begins and ends');
