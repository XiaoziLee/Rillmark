import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCode,line,source} from './helpers/mac-long-code.mjs';

await test(async(p,k,f,q)=>{
  await macCode(p,q);
  const open=(body,at)=>p.evaluate(async({body,at})=>{
    loadFile({text:body,name:'Close.md'});draw(at);await settleCode();
  },{body,at});
  const check=async(text,pos,changed=false)=>{
    const actual=await p.evaluate(()=>[serialized(),active.start+active.field.selectionStart,dirty]);
    assert.ok(actual[0]===text,'unexpected source change at '+pos);
    assert.deepEqual(actual.slice(1),[pos,changed]);
  };
  const colors=q('.editing .mac-code-layer');
  // Exactly 5 x 4096 units before the closing marker. A leading BOM and
  // mixed physical line endings must not enter the logical offsets.
  for(const marker of ['~~~','\x60\x60\x60\x60']){
    const head=marker+'js\n',tail='  '+marker+marker[0]+' ';
    const body=head.padEnd(63,'a')+'\n'+('const y = 2;'.padEnd(63,' ')+'\n').repeat(319);
    assert.equal(body.length,5*4096);
    const raw='\ufeff'+body.replaceAll('\n','\r\n')+tail+'\n\n'+source;
    const pos=body.length-1;
    await open(raw,pos);
    assert.equal(await colors.count(),1);
    await k.press('Delete');
    await check(raw,pos+1);
    assert.equal(await colors.count(),0);
    assert.ok((await f.inputValue()).endsWith(tail));
    await k.press('Escape');
    assert.ok(await p.evaluate(raw=>serialized()===raw,raw));
    assert.equal(await p.evaluate(()=>dirty),false);
  }
  const edge=source.indexOf(line(53))-1,joined=source.slice(0,edge)+source.slice(edge+1);
  for(const key of ['Delete','Backspace','beforeinput']){
    const at=edge+Number(key==='Backspace');
    await open(source,at);
    if(key==='beforeinput')await f.evaluate(e=>e.dispatchEvent(new InputEvent('beforeinput',
      {inputType:'deleteContentForward',bubbles:true,cancelable:true})));
    else await k.press(key);
    await check(joined,edge,true);
    assert.ok((await colors.textContent()).includes(line(52)+line(53)));
    await k.press('Meta+z');await check(source,at);
    await k.press('Meta+Shift+z');await check(joined,edge,true);
    await k.insertText('🌙');
    await check(joined.slice(0,edge)+'🌙'+joined.slice(edge),edge+2,true);
  }
  // An apparent shorter closer inside a wider fence is still program text.
  const wide=source.replace('~~~javascript','~~~~javascript').replace('\n~~~\n','\n~~~~\n');
  const inner=wide.replace(line(53),'~~~');
  await open(inner,edge+1);
  await k.press('Delete');await check(inner.slice(0,edge+1)+inner.slice(edge+2),edge+1,true);
  await k.press('Meta+z');await check(inner,edge+1);
},{width:1040,height:700});
console.log('Mac forward delete joins the actual two code lines, protects detached closers, preserves CRLF and replays both carets');
