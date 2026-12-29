import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const source='~~~~markdown\n'+'word example\n'.repeat(3400)+'~~~~\n\n'+'下一段\n\n'.repeat(3600);
  const open=async()=>p.evaluate(text=>{
    loadFile({name:'长代码.md',text});draw(7800);
    const {field,block}=active;
    if(!block.literal||block.kind!=='code'||block.literal.prefix||block.literal.suffix)
      throw Error('expected an interior source fragment');
    field.setSelectionRange(0,field.value.length);
    return [active.start,active.end];
  },source);
  for(const sample of ['$$\nx^2\n$$','\\[\na=b\n\\]','### 不是标题','**原文**']){
    const [a,b]=await open();
    await k.insertText(sample);
    const intended=source.slice(0,a)+sample+source.slice(b);
    assert.equal(await p.evaluate(()=>state.text===serialized()),true);
    assert.ok(await p.evaluate(text=>state.text===text,intended));
    assert.deepEqual(await f.evaluate(el=>[!!active.block.literal,el.className,
      active.node.querySelectorAll('.equation,.mac-equation,.typeset,.inline-sheet').length]),
      [true,'',0],sample);
    await k.press('Meta+z');
    await p.waitForFunction(()=>!flow.reading&&!dirty);
    assert.ok(await p.evaluate(text=>state.text===text,source));
  }

  // The same keys in a new paragraph still create a math block.
  await p.evaluate(()=>{loadFile({name:'新稿.md',text:''});draw(0)});
  await k.insertText('$$');await k.press('Enter');await k.insertText('x^2');
  assert.equal(await q('.mac-equation').count(),1);
  assert.equal(await q('.equation-preview math').count(),1);
  // A separate, complete equation still gets the live card.
  await p.evaluate(()=>{loadFile({name:'正常.md',text:'$$\nx^2\n$$'});draw(4)});
  assert.equal(await q('.mac-equation').count(),1);
  assert.equal(await q('.equation-preview math').count(),1);
});
