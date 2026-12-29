import {test} from './browser.mjs';
import assert from 'node:assert/strict';

const source='| 项 | 第二列 | 注 |\n| :--- | ---: | --- |\n| **甲** | "原样" | x\\|y |\n| 乙 | 丙 | 丁 |';
const cut=(p,mode='accept')=>p.evaluate(mode=>{
  const field=document.activeElement;
  field.dispatchEvent(new KeyboardEvent('keydown',{key:'x',ctrlKey:true,bubbles:true,cancelable:true}));
  const event=new ClipboardEvent('cut',{bubbles:true,cancelable:true,clipboardData:new DataTransfer()});
  const data=event.clipboardData,set=data.setData.bind(data);
  data.setData=(type,value)=>{
    if(mode==='blocked')throw Error('blocked');
    if(mode==='ignore')return;
    if(mode==='plain'&&type==='text/html')throw Error('plain only');
    set(type,mode==='short'?value.slice(0,-1):value);
  };
  field.dispatchEvent(event);
  return {taken:event.defaultPrevented,text:data.getData('text/plain'),html:data.getData('text/html')};
},mode);
for(const header of [false,true])await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'剪切.md',text}),source);
  await q(header?'th':'td').nth(1).click();await k.press('Control+l');
  const selected=q('.grid-editor tr[aria-selected=true]');
  const rows=()=>p.evaluate(()=>call({op:'grid',action:'parse',text:state.text}).rows);
  const initial=await rows();
  for(const mode of ['blocked','ignore','short']){
    assert.ok((await cut(p,mode)).taken);
    assert.equal(await selected.count(),1);
    assert.deepEqual(await p.evaluate(()=>[state.text,dirty]),[source,false]);
  }
  const result=await cut(p,header?'plain':'accept');
  assert.ok(result.taken);
  assert.equal(result.text,header?'项\t第二列\t注':'**甲**\t"""原样"""\tx|y');
  if(!header)assert.match(result.html,/<td>\*\*甲\*\*<\/td>/);
  const expected=structuredClone(initial);
  expected[header?0:1]=['','',''];
  assert.deepEqual(await rows(),expected);
  assert.equal(await selected.count(),0);
  assert.equal(await q('.grid-editor input:focus').getAttribute('data-col'),'1');
  await k.press('Escape');await k.press('Control+z');
  assert.deepEqual(await p.evaluate(()=>[state.text,dirty]),[source,false]);
  await k.press('Control+Shift+z');
  assert.deepEqual(await rows(),expected);
});
console.log('Whole-row cuts retain all fields on clipboard refusal and clear exactly one row in one undoable action');
