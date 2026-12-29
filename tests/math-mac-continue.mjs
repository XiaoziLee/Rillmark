import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,a,b=a)=>p.evaluate(({text,a,b})=>{loadFile({name:'续段.md',text});draw(a,b)},{text,a,b});
  const snapshot=()=>p.evaluate(()=>[serialized(),active.field.value,active.field.selectionStart,dirty]);
  for(const [l,r] of [['$$\n','\n$$'],['$$','$$'],['\\[\n','\n\\]'],['~~~ math\n','\n~~~']]){
    const x=l+'x^2'+r,end=l.length+3;
    for(const next of ['','\n### 标题','\n\n> 引语','\n\n另一段','\n\n- [ ] 校验','\n\n\n\n已空行']){
      const text=x+next,tail=next.startsWith('\n#')?'\n'+next:next;
      await open(text,end);await k.press('Meta+Enter');
      assert.deepEqual(await snapshot(),[x+'\n\n'+tail,'',0,true]);
      await k.insertText('新字');assert.deepEqual(await snapshot(),[x+'\n\n新字'+tail,'新字',2,true]);
      await k.press('Meta+z');await k.press('Meta+z');
      assert.deepEqual(await snapshot(),[text,x,end,false]);
      await k.press('Meta+Shift+z');assert.deepEqual(await snapshot(),[x+'\n\n'+tail,'',0,true]);
    }
    await open(x,end-1);await k.press('Meta+Enter');await k.insertText('Z');
    assert.deepEqual(await snapshot(),[l+'x^Z2'+r,l+'x^Z2'+r,end,true]);
    await open(x,end-1,end);await k.press('Meta+Enter');assert.equal(await f.inputValue(),x);
    assert.equal(await f.evaluate(el=>el.selectionEnd-el.selectionStart),1);
  }
  const before='\ufeff甲\r\n\r\n$$\r\nx^2\r\n$$',after='\n\n### 参考标题\r尾';
  await open(before+after,9);await k.press('Meta+Enter');await k.insertText('新');
  assert.equal(await p.evaluate(()=>serialized()),before+'\r\n\r\n新'+after);
  await k.press('Meta+z');await k.press('Meta+z');assert.equal(await p.evaluate(()=>serialized()),before+after);
  const dense='$$\nx^2\n$$\n\n'+'段落正文。\n\n'.repeat(3600);
  await open(dense,6);await k.press('Meta+Enter');await k.insertText('新');
  assert.equal(await p.evaluate(()=>serialized()===state.saved.replace('段落正文','新\n\n段落正文')&&state.dense),true);
});
console.log('Mac Command-Return adds its own paragraph only at the TeX end, preserving neighbours, selections and undo');
