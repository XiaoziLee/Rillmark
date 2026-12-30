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
  for(const dense of [false,true])for(const back of [false,true])for(const editing of [false,true]){
    const text=doc+(dense?'\n\nOther words'.repeat(3300):'');
    await p.evaluate(({text,at})=>{
      loadFile({name:'River.md',text});
      if(at!=null)draw(at);
    },{text,at:editing?(back?text.indexOf('Bright'):text.indexOf('Upstream')):null});
    const check=async()=>assert.deepEqual(await p.evaluate(()=>{
      const f=active?.field;
      return f&&[active.start+f.selectionStart,active.start+f.selectionEnd,
        f.selectionDirection,f===document.activeElement,!!active.node.querySelector('blockquote .mac-text-selection'),
        !!active.node.querySelector('li input:checked')];
    }),[a,b,back?'backward':'forward',true,true,true],JSON.stringify({dense,back,editing}));
    await drag(back);await check();
    await k.insertText('河岸');
    assert.ok(await p.evaluate(s=>serialized()===s,text.slice(0,a)+'河岸'+text.slice(b)));
    await k.press('Meta+z');await check();
    assert.ok(await p.evaluate(s=>serialized()===s&&!dirty,text));
    await k.press('Backspace');
    assert.ok(await p.evaluate(s=>serialized()===s,text.slice(0,a)+text.slice(b)));
    await k.press('Meta+z');await check();
  }
  // Leave the live paragraph, then return to it before releasing. A
  // stale remote hit must not survive the last move inside the heading.
  await p.evaluate(text=>{loadFile({name:'Return.md',text});draw(text.indexOf('Upstream'))},doc);
  const from=await macTextPoint(p,'Upstream',3),over=await macTextPoint(p,'waters',3);
  const stop=await macTextPoint(p,'Upstream',7);
  await p.mouse.move(...from);await p.mouse.down();
  await p.mouse.move(...over,{steps:10});await p.mouse.move(...stop,{steps:10});await p.mouse.up();
  assert.deepEqual(await f.evaluate(el=>[active.start+el.selectionStart,active.start+el.selectionEnd]),[a,a+4]);
  await k.insertText('木');
  assert.equal(await p.evaluate(()=>serialized()),doc.slice(0,a)+'木'+doc.slice(a+4));
  // Copy in a read-only document is still an ordinary DOM range.
  await p.evaluate(text=>{loadFile({name:'Read.md',text});state.readOnly=true;draw()},doc);
  await drag(false);
  assert.equal(await f.count(),0);
  assert.ok(await p.evaluate(()=>getSelection().toString().includes('clear morning')));
},{width:830,height:780});
console.log('Mac drag selection across reading paragraphs supports direct replacement, deletion and directed undo');
