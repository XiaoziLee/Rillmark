import {smartTab} from './helpers/smart-tab.mjs';
import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(smartTab);
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const markdown='\ufeff### 照片\r\n\r\n- **调整** [亮度](#照片)\n- \\(x^2\\) 与 $x_i$\r\n\r\n' +
    '~~~text\n**代码**\n~~~\r\n\r\n$$\n**公式**\n$$\r\n\r\n\x60尾部\x60';
  const normalized=markdown.slice(1).replaceAll('\r\n','\n');
  await p.evaluate(text=>{loadFile({name:'源码.md',text});draw(4)},markdown);
  await k.press('Meta+/');
  const source=q('#raw');
  const place=i=>source.evaluate((el,i)=>el.setSelectionRange(i,i),i);
  for(const [needle,span] of [
    ['整','**调整**'],['度','[亮度](#照片)'],['^','\\(x^2\\)'],['i','$x_i$'],['部','\x60尾部\x60']
  ])for(const back of [true,false]){
    await place(normalized.indexOf(needle));
    await k.press(back?'Shift+Tab':'Tab');
    const goal=normalized.indexOf(span)+(back?0:span.length);
    assert.deepEqual(await source.evaluate(el=>[el.selectionStart,el.selectionEnd,serialized(),dirty]),
      [goal,goal,markdown,false],span);
  }
  for(const needle of ['码**','式**']){
    const at=normalized.indexOf(needle);
    await place(at);await k.press('Tab');
    assert.equal(await source.inputValue(),normalized.slice(0,at)+'    '+normalized.slice(at));
    await k.press('Meta+z');assert.equal(await p.evaluate(()=>serialized()),markdown);
  }
  await place(normalized.indexOf('部'));await k.press('Tab');await k.insertText('。');
  await k.press('Meta+/');assert.equal(await p.evaluate(()=>serialized()),markdown+'。');
  await k.press('Meta+z');assert.equal(await p.evaluate(()=>serialized()),markdown);

  // A fence body in a split source editor can look like a paragraph of
  // formatted text. The marker is thousands of bytes outside this field.
  const chunk='plain\n\n'.repeat(1800);
  for(const literal of [false,true]){
    const text=(literal?'~~~text\n':'')+chunk+'**目标**\n\n'+chunk+(literal?'~~~\n':'')+'abc\n\n'.repeat(450000);
    const at=text.indexOf('标');
    await p.evaluate(async({text,at})=>{
      await webOpen(new File([text],'长稿.md'));
      if(!state.raw)toggleSource();
      draw(at);
    },{text,at});
    const field=q('#paper textarea:focus');
    assert.ok(await p.evaluate(()=>state.large&&state.raw&&active.start>0));
    await k.press('Tab');
    if(literal){
      assert.ok((await field.inputValue()).includes('**目    标**'));
      await k.press('Meta+z');await p.waitForFunction(()=>!dirty);
    }else{
      assert.deepEqual(await field.evaluate(el=>[active.start+el.selectionStart,dirty]),[at+3,false]);
    }
  }
});
console.log('Source Tab keeps BOM, line endings, parenthesized TeX and split code block ownership');
