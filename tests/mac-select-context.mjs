import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,a,b=a)=>p.evaluate(({text,a,b})=>{
    loadFile({name:'范围.md',text});draw(a,b);
  },{text,a,b});
  const selected=()=>f.evaluate(t=>t.value.slice(t.selectionStart,t.selectionEnd));
  const menu=command=>p.evaluate(command=>rillNative({type:'menu',command}),command);
  const source=()=>p.evaluate(()=>state.text);
  for(const [text,at,expected] of [
    ['先读完。下一句！末尾。',5,'下一句！'],['### 先读完。下一句！',6,'先读完。下一句！'],
    ['> 前文\n>\n> > 两句。一行。',12,'两句。一行。'],
    ['- [ ] 未办\n- [x] 已办',6,'未办'],['4. 前文\n5. 本行',10,'本行'],
    ['~~~js\nlet a=5;\nlet b=6;\n~~~',18,'let b=6;'],['$$\nx=y\ny=z\n$$',5,'x=y']
  ]){
    for(const run of [()=>k.press('Meta+l'),()=>menu('select-context')]){
      await open(text,at);await run();
      assert.equal(await q('#stats-panel').count(),0);
      assert.equal(await selected(),expected,text);assert.equal(await source(),text);
    }
  }
  await open('### 段落\n\n第二段',5);await k.press('Meta+/');await k.press('Meta+l');
  assert.equal(await selected(),'### 段落');
  await k.press('Meta+/');await k.press('Control+l');
  await q('#line-number:focus').waitFor();await k.press('Escape');
  await menu('count');await q('#line-number:focus').waitFor();await k.press('Escape');
  await open('| 一 | 二 |\n|---|---|\n| 光 | 影 |',0);
  await k.press('Escape');await q('td').last().click();
  for(const run of [()=>k.press('Meta+l'),()=>menu('select-context')]){
    await run();assert.equal(await q('tr[aria-selected=true] td').count(),2);
    await k.press('Escape');assert.equal(await q('tr[aria-selected=true]').count(),0);
  }
});
