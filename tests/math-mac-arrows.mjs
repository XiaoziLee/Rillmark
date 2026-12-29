import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async (p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,pos)=>p.evaluate(({text,pos})=>{loadFile({name:'公式边界.md',text});draw(pos)},{text,pos});
  const check=async(text,field,pos)=>assert.deepEqual(await f.evaluate(el=>[
    serialized(),el.value,el.selectionStart,el.selectionEnd,el===document.activeElement,dirty]),[text,field,pos,pos,true,false]);
  const before='动能与速度',after='下面一段',body='E=\\frac{1}{2}mv^2';
  for(const [l,r] of [['$$\n','\n$$'],['$$','$$'],['\\[\n','\n\\]'],['~~~ math\n','\n~~~']]){
    const expr=l+body+r,text=before+'\n\n'+expr+'\n\n'+after;
    for(const [at,key,pos] of [[2,'ArrowDown',l.length],[before.length,'ArrowRight',l.length],
      [text.length-2,'ArrowUp',l.length+body.length],[text.length-after.length,'ArrowLeft',l.length+body.length]]){
      await open(text,at);await k.press(key);await check(text,expr,pos);
      assert.equal(await q('.mac-equation').count(),1);
      await k.insertText('Z');assert.equal(await p.evaluate(()=>serialized()),
        text.replace(body,pos===l.length?'Z'+body:body+'Z'));
      await k.press('Meta+z');await check(text,expr,pos);
      await k.press(pos===l.length?'ArrowUp':'ArrowDown');
      const target=pos===l.length?before:after;
      const to=await f.evaluate(el=>el.selectionStart);
      await check(text,target,to);
      if(pos===l.length)assert.ok(to<before.length);
      else assert.equal(to,after.length);
    }
  }
  const expr='$$\nx^2\n$$';
  for(const [next,pos] of [['### 关系',6],['> 引文',3],['- [ ] 核对',7],['$$\ny^2\n$$',3],['正文',2]]){
    const text=expr+'\n\n'+next;
    await open(text,6);await k.press('ArrowDown');await check(text,next,pos);
    await k.insertText('新');assert.equal(await p.evaluate(()=>serialized()),
      expr+'\n\n'+next.slice(0,pos)+'新'+next.slice(pos));
  }
  const compact=expr+'\n### 紧邻标题';
  await open(compact,6);await k.press('ArrowDown');await check(compact,'### 紧邻标题',6);
  const long='段落正文。\n\n'.repeat(31)+expr+'\n\n### 就近标题\n\n'+'长稿正文。\n\n'.repeat(3600);
  await open(long,long.indexOf('x^2')+3);
  await p.evaluate(()=>{scrollPane.scrollTop=scrollPane.scrollHeight});
  await p.waitForFunction(()=>blocks[blocks.indexOf(active.block)+1]?.start>active.end+1000);
  await k.press('ArrowDown');await check(long,'### 就近标题',4);
  await k.press('ArrowUp');await check(long,expr,6);
  await k.press('Meta+/');assert.equal(await q('#raw').count(),1);
  assert.ok(await p.evaluate(()=>!dirty&&serialized().includes('x^2')));
});
console.log('Mac arrow navigation enters TeX inside four delimiter styles and leaves for the nearest visible source character');
