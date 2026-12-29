import {test} from './browser.mjs';
import assert from 'node:assert/strict';

const source='| 项 | 链接 | 注 |\n| :--- | ---: | --- |\n| **甲** | [乙](c.md) | a\\|b |\n| 末 | 二 | 三 |';
for(const [selector,key,index] of [['th','Backspace',0],['td','Delete',1]])await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'清空.md',text}),source);
  const parse=()=>p.evaluate(()=>call({op:'grid',action:'parse',text:state.text}));
  const selected=q('tr[aria-selected=true]');
  const before=await parse();
  await q(selector).nth(1).click();
  await k.press('Control+l');
  for(const condition of ['readOnly','busy','switching','composition','repeat']){
    await p.evaluate(({condition,key})=>{
      const previous=[state.readOnly,pageBusy,switching];
      try{
        if(condition==='busy')pageBusy=true;
        if(condition==='readOnly')state.readOnly=true;
        if(condition==='switching')switching=true;
        const e=new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,
          isComposing:condition==='composition',repeat:condition==='repeat'});
        document.activeElement.dispatchEvent(e);
        if(!e.defaultPrevented&&condition!=='composition')throw Error('unexpected native deletion');
      }finally{[state.readOnly,pageBusy,switching]=previous}
    },{key,condition});
    assert.equal(await selected.count(),1);
    assert.deepEqual(await parse(),before);
  }
  await k.press(key);
  const after=await parse(),expected=structuredClone(before.rows);
  expected[index]=['','',''];
  assert.deepEqual(after.rows,expected);
  assert.deepEqual(after.align,before.align);
  assert.equal(await selected.count(),0);
  assert.equal(await q('.grid-editor input:focus').getAttribute('data-col'),'1');
  // Clearing a blank row again must not consume another undo.
  await k.press('Meta+l');await k.press('Backspace');
  await k.press('Escape');await k.press('Control+z');
  assert.deepEqual(await p.evaluate(()=>[state.text,dirty]),[source,false]);
  await k.press('Control+Shift+z');
  assert.deepEqual(await parse(),after);
});
await test(async(p,k,f,q)=>{
  const text='| 表头 |\n| :---: |\n| 甲 |\n| 乙 |';
  const rows=()=>p.evaluate(()=>call({op:'grid',action:'parse',text:state.text}).rows);
  await p.evaluate(text=>loadFile({name:'单列.md',text}),text);
  await q('td').first().click();await k.press('Meta+l');await k.press('Backspace');
  assert.deepEqual(await rows(),[['表头'],[''],['乙']]);
  await k.press('Control+l');await k.press('Control+Shift+Backspace');
  assert.deepEqual(await rows(),[['表头'],['乙']]);
});
console.log('Selected rows clear as one edit, retaining alignment, focus and the separate row removal shortcut');
