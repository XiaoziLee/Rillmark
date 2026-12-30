import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const tail=' $\\frac{1}{2}$ [Bay] \r\n\r\n[Bay]: #Harbor "Port"\n\n## Harbor';
  const select=async(line,start,end=start)=>{
    const text='\ufeff'+line+tail;
    await p.evaluate(({text,start,end})=>{
      rillNative({type:'opened',name:'Log.md',text,documentId:28});draw(start,end);
      active.field.setSelectionRange(start,end,'backward');
    },{text,start,end});
    return text;
  };
  const check=async(text,a,b=a)=>{
    assert.deepEqual(await f.evaluate(el=>[serialized(),active.start+el.selectionStart,
      active.start+el.selectionEnd,document.activeElement===el]),[text,a,b,true]);
    if(a!==b)assert.equal(await f.evaluate(el=>el.selectionDirection),'backward');
  };
  for(const [prefix,atom,label] of [
    ['🌊 ','[**日出**][Bay]','**日出**'],['### ','[Bay][]','Bay'],
    ['> ','[Bay]','Bay'],['- [x] ','[Dawn][Bay]','Dawn']
  ]){
    const start=prefix.length+1+(label.includes('**')?2:0),end=start+2;
    const before=await select(prefix+atom,start,end);
    const after=before.replace(atom,label);
    await k.press('Meta+k');await check(after,start-1,end-1);
    assert.equal(await q('.inline-sheet a').count(),1);
    assert.equal(await q('.inline-sheet mfrac').count(),1);
    await k.press('Meta+z');await check(before,start,end);
    await k.press('Meta+Shift+z');await check(after,start-1,end-1);
    await k.press('Meta+s');assert.equal(await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1).text),after);
  }
  for(const [line,at] of [['[湾][Bay]',6],['![Bay][]',3],['[Bay][]',6]]){
    const text=await select(line,at);
    await k.press('Meta+k');await check(text,at);
    assert.equal(await p.evaluate(()=>dirty),false);
  }
});
console.log('Command-K removes only the selected Mac reference wrapper, keeping shared targets and backward selections intact');
