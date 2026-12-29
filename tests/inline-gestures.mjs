import assert from 'node:assert/strict';
import {test} from './browser.mjs';

const family='👨‍👩‍👧‍👦',accent='e\u0301';
const line='前 **甲'+family+accent+'乙** [链接](https://example.invalid) 后';
for(const large of [false,true])await test(async(p,k,f,q)=>{
  await p.evaluate(async({large,line})=>{
    const text=line+'\n\n第二段目标\n\n';
    if(large)await webOpen(new File([text,'Tail\n\n'.repeat(380000)],'long.md'));
    else loadFile({name:'short.md',text});
    draw(0);
  },{large,line});
  const xy=(node,offset)=>node.evaluate((element,at)=>{
    const range=new Range();
    range.setStart(element.firstChild,at);range.setEnd(element.firstChild,at+1);
    const r=range.getBoundingClientRect();
    return [r.left+1,r.top+r.height/2];
  },offset);
  const strong=q('.inline-sheet strong');
  await strong.waitFor();
  const start=await xy(strong,0),end=await xy(strong,1+family.length+accent.length);
  await k.down('Shift');
  await p.mouse.click(...end);
  await k.up('Shift');
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),line.slice(0,line.indexOf('乙')));
  assert.equal(await q('#stream-selection').count(),0);
  await f.evaluate(el=>el.setSelectionRange(0,0));await strong.waitFor();
  await p.mouse.move(...start);await p.mouse.down();await p.mouse.move(...end,{steps:8});await p.mouse.up();
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'甲'+family+accent);
  assert.equal(await q('#stream-selection').count(),0);
  if(!large)return;
  await f.evaluate(el=>el.setSelectionRange(0,0));
  await strong.waitFor();
  const link=await xy(q('.inline-sheet a'),0);
  const outside=await xy(q('#paper p').filter({hasText:'第二段目标'}),3);
  await p.mouse.move(...link);await p.mouse.down();
  await p.mouse.move(...outside,{steps:8});await p.mouse.up();
  await p.waitForFunction(()=>streamSelection.current?.data);
  assert.equal(await p.evaluate(()=>streamSelection.current.data.text),line.slice(line.indexOf('链接'))+'\n\n第二段');
  assert.ok(await p.evaluate(()=>!dirty&&!active&&document.activeElement.id==='stream-selection'));
});
console.log('inline Shift and drag keep local graphemes and transfer only cross-paragraph drags to the stream');
