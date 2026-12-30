import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macTextPoint} from './helpers/mac-text-point.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const doc='### Upstream **river**\n\n> A clear morning\n\n- [x] Bright waters\n\nBelow green banks';
  const a=doc.indexOf('Upstream')+3,b=doc.indexOf('waters')+3;
  const drag=async back=>{
    const first=await macTextPoint(p,'Upstream',3),last=await macTextPoint(p,'waters',3);
    const [begin,finish]=back?[last,first]:[first,last];
    await p.mouse.move(...begin);await p.mouse.down();
    await p.mouse.move(...finish,{steps:12});await p.mouse.up();
  };
  for(const dense of [false,true])for(const back of [false,true]){
    const text=doc+(dense?'\n\nOther words'.repeat(3300):'');
    await p.evaluate(text=>loadFile({name:'River.md',text}),text);
    const check=async()=>assert.deepEqual(await p.evaluate(()=>{
      const f=active?.field;
      return f&&[active.start+f.selectionStart,active.start+f.selectionEnd,
        f.selectionDirection,f===document.activeElement,!!active.node.querySelector('blockquote .mac-text-selection'),
        !!active.node.querySelector('li input:checked')];
    }),[a,b,back?'backward':'forward',true,true,true],JSON.stringify({dense,back}));
    await drag(back);await check();
    await k.insertText('河岸');
    assert.ok(await p.evaluate(s=>serialized()===s,text.slice(0,a)+'河岸'+text.slice(b)));
    await k.press('Meta+z');await check();
    assert.ok(await p.evaluate(s=>serialized()===s&&!dirty,text));
    await k.press('Backspace');
    assert.ok(await p.evaluate(s=>serialized()===s,text.slice(0,a)+text.slice(b)));
    await k.press('Meta+z');await check();
  }
  // Copy in a read-only document is still an ordinary DOM range.
  await p.evaluate(text=>{loadFile({name:'Read.md',text});state.readOnly=true;draw()},doc);
  await drag(false);
  assert.equal(await f.count(),0);
  assert.ok(await p.evaluate(()=>getSelection().toString().includes('clear morning')));
},{width:830,height:780});
console.log('Mac drag selection across reading paragraphs supports direct replacement, deletion and directed undo');
