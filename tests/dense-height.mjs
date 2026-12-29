import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(12000);
  const original='\ufeff'+Array.from({length:3200},(_,i)=>'正文'+i+(i%2?'\r\n\r\n':'\n\n')).join('');
  await p.evaluate(async text=>{
    loadFile({name:'长篇.md',text});
    await flow.jump({page:0,offset:state.text.indexOf('正文1632\n')});
  },original);
  assert.deepEqual(await p.evaluate(()=>[state.dense,state.large,active.field.value]),[true,false,'正文1632']);
  const supported=await p.evaluate(()=>CSS.supports('field-sizing','content'));
  const measure=async (native=supported)=>{
    const data=await f.evaluate(async el=>{
      const frame=()=>new Promise(ok=>requestAnimationFrame(ok));
      await frame();await frame();
      const rect=el.getBoundingClientRect(),pane=scrollPane.getBoundingClientRect();
      const runs=Array.from(paper.querySelectorAll('.flow-run'),r=>r.getBoundingClientRect());
      return {focus:document.activeElement===el,native:el.style.getPropertyValue('field-sizing')==='content',
        top:rect.top-pane.top,height:el.clientHeight,content:el.scrollHeight,visible:rect.top<pane.bottom&&rect.bottom>pane.top,
        overlaps:runs.some((r,i)=>i&&r.top<runs[i-1].bottom-1),mounted:blocks.length};
    });
    assert.equal(data.native,native);
    assert.ok(data.focus&&data.visible&&data.content<=data.height+1&&!data.overlaps&&data.mounted<250,JSON.stringify(data));
    return data;
  };
  const before=await measure();
  await f.dispatchEvent('compositionstart');
  await f.evaluate(el=>{
    el.value='中文组词\n第二行\n第三行';
    el.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true}));
  });
  const marked=await measure();
  assert.ok(marked.height>before.height+24);
  assert.ok(Math.abs(marked.top-before.top)<3);
  assert.ok(await p.evaluate(text=>serialized()===text,original));
  await f.dispatchEvent('compositionend');
  const expected=original.slice(1).replaceAll('\r\n','\n').replace('正文1632','中文组词\n第二行\n第三行');
  assert.ok(await p.evaluate(text=>state.text===text,expected));
  await k.press('Control+z');
  assert.ok(await p.evaluate(text=>serialized()===text,original));
  assert.equal((await measure()).height,before.height);
  await f.fill('中文正文换行。'.repeat(14));
  const wide=await measure();
  await p.setViewportSize({width:380,height:760});
  const narrow=await measure();
  assert.ok(narrow.height>wide.height);
  await f.fill('短');
  assert.ok((await measure()).height<narrow.height);
  await f.fill('# 标题');
  await measure(false);
  await k.press('Control+Home');
  assert.equal(await f.inputValue(),'正文0');
  await measure();
});
console.log('Dense prose keeps its virtual scroll anchor, IME and adjacent runs when wrapping, shrinking or undoing');
