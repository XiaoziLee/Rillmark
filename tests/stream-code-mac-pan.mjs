import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCode,atSeam,source} from './helpers/mac-long-code.mjs';

await test(async(p,k,f,q)=>{
  await macCode(p,q,'scroll');
  await atSeam(p);
  const tick=()=>p.evaluate(()=>settleCode());
  const panes=()=>p.evaluate(()=>[...paper.querySelectorAll('.mac-code-part :is(pre,textarea)')].map(e=>e.scrollLeft));
  const aligned=async x=>{
    await tick();
    const offsets=await panes();
    assert.ok(offsets.length>=2&&offsets.every(n=>Math.abs(n-x)<1),JSON.stringify({offsets,x}));
  };
  const token=q('.mac-code-part .syntax-string').filter({hasText:'"river 0054"'});
  const xy=right=>token.evaluate((t,right)=>{
    const s=right?t.nextElementSibling.lastChild:t.firstChild;
    const n=right?s.length-4:4;
    const range=document.createRange();
    range.setStart(s,n);range.setEnd(s,n+1);
    const {x,y,height}=range.getBoundingClientRect();
    return [x+1,y+height/2];
  },right);
  const original=async()=>assert.deepEqual(await p.evaluate(text=>[serialized()===text,dirty],source),[true,false]);
  for(const right of [false,true]){
    const x=await token.evaluate((s,right)=>{
      const pre=s.closest('pre');
      pre.scrollLeft=right?10000:166;
      return pre.scrollLeft;
    },right);
    assert.ok(x>=166);
    await aligned(x);
    const before=await xy(right);
    await p.mouse.click(...before);
    await aligned(x);
    const after=await xy(right);
    assert.ok(before.every((v,i)=>Math.abs(v-after[i])<1),JSON.stringify({before,after}));
    const line=source.indexOf('"river 0054"');
    const position=right?source.indexOf('\n',line)-4:line+4;
    assert.equal(await p.evaluate(()=>active.start+active.field.selectionStart),position);
    if(!right){
      await k.insertText('溪');
      assert.equal(await p.evaluate(()=>serialized()),source.slice(0,position)+'溪'+source.slice(position));
      await aligned(x);
      await k.press('Meta+z');await aligned(x);await original();
      await k.press('Meta+Shift+z');await aligned(x);
      await k.press('Meta+z');await aligned(x);await original();
    }
    await k.press('Escape');await aligned(x);await original();
  }
  // A pan in the native field updates the visible portions before and after it.
  await p.mouse.click(...await xy(true));
  await f.evaluate(e=>e.scrollLeft=118);
  await aligned(118);
  await p.evaluate(()=>codePreferences.open());
  await q('#code-wrap').selectOption('wrap');
  await q('#code-options button[type=submit]').click();await tick();
  assert.equal(await q('.mac-code-part.fence-scroll,.mac-code-part.fragment-scroll').count(),0);
  await aligned(0);await original();
},{width:440,height:710});
console.log('Long Mac code shares its horizontal viewport across sections, history, wrap changes and the last visible column');
