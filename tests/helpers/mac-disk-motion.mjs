import assert from 'node:assert/strict';
import {diskDrag} from './mac-disk-drag.mjs';

export async function diskMotion(p,k,q){
  const prepare=await diskDrag(p,k,q);
  return async function drag(start,end){
    const {begin,last,text}=await prepare(start,end,end[0]);
    const at=([word,index])=>text.indexOf(word)+index;
    const anchor=at(start),focus=at(end);
    await p.mouse.move(...begin);await p.mouse.down();
    await p.mouse.move(...last,{steps:6});await p.mouse.up();
    const original=()=>p.evaluate(()=>{
      const s=streamSelection.current;
      return [s?.anchor.offset,s?.focus.offset,s?.data?.text,document.activeElement.id,dirty];
    });
    const unchanged=async()=>assert.deepEqual(await original(),[anchor,focus,
      text.slice(Math.min(anchor,focus),Math.max(anchor,focus)),'stream-selection',false]);
    await unchanged();
    const selection=async pos=>{
      const a=Math.min(anchor,pos),b=Math.max(anchor,pos);
      const value=await p.evaluate(()=>{
        const f=active?.field;
        if(!f)return;
        return [active.start+f.selectionStart,active.start+f.selectionEnd,f.selectionDirection,
          f.value.slice(f.selectionStart,f.selectionEnd),!!active.node.querySelector('.mac-text-selection'),
          document.activeElement===f,dirty,pageEdits.size];
      });
      assert.deepEqual(value,[a,b,anchor>pos?'backward':'forward',text.slice(a,b),true,true,false,0]);
    };
    const replace=async(pos,word)=>{
      await selection(pos);
      if(word)await k.insertText(word);
      else await k.press('Backspace');
      await p.waitForFunction(()=>dirty&&!flow.reading);
      const patches=await p.evaluate(()=>sortedPatches());
      assert.equal(patches.length,1);
      const [{original,text:changed,offset}]=patches;
      const disk=s=>'\ufeff'+s.replaceAll('\n','\r\n');
      const before=disk(text),after=disk(text.slice(0,Math.min(anchor,pos))+word+text.slice(Math.max(anchor,pos)));
      assert.ok(offset===0&&original.startsWith(before));
      assert.ok(Buffer.from(changed).equals(Buffer.from(after+original.slice(before.length))),'changed bytes outside selection');
      await k.press('Meta+z');
      await p.waitForFunction(()=>!dirty&&!flow.reading);
      await selection(pos);
    };
    return {text,anchor,focus,last,selection,replace,unchanged};
  };
}
