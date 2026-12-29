import {test} from './browser.mjs';
import assert from 'node:assert/strict';

async function add(q,key,value){
  await q('#phrase-short').fill(key);
  await q('#phrase-long').fill(value);
  await q('#phrase-add').click();
}
async function open(q){
  await q('#view').click();await q('#phrases-open').click();await q('#phrases').waitFor();
}

await test(async (p,k,f,q)=>{
  await f.fill('保留原文');await f.evaluate(n=>n.setSelectionRange(1,3,'backward'));
  await k.press('Control+,');
  await q('#preferences input[type=search]').fill('短语');
  await q('#phrases-open').click();
  assert.equal(await q('#preferences').isVisible(),false);
  const toggle=q('#phrases-toggle'),rows=q('#phrase-list li');
  assert.equal(await toggle.getAttribute('aria-pressed'),'false');
  await add(q,'a b','空格');assert.equal(await rows.count(),0);
  await add(q,'omw','在路上');await add(q,'omw','错');
  assert.equal(await rows.count(),1);assert.match(await q('#phrases output').innerText(),/已存在/);
  await add(q,'地址','<img src=x onerror="throw 1">');
  assert.equal(await rows.locator('img').count(),0);
  assert.match(await rows.last().innerText(),/<img/);
  await rows.last().getByText('编辑').click();await q('#phrase-cancel').click();
  await rows.last().getByText('编辑').click();await add(q,'地址','上海市');
  assert.equal(await rows.last().locator('span').innerText(),'地址 → 上海市');
  await rows.first().getByText('停用').click();
  await q('#phrase-done').click();
  await q('#phrases').waitFor({state:'detached'});
  assert.deepEqual(await f.evaluate(n=>[n.value,n.selectionStart,n.selectionEnd,n.selectionDirection]),
    ['保留原文',1,3,'backward']);
  await f.fill('地址');await k.press('Space');assert.equal(await f.inputValue(),'地址 ');
  await open(q);await toggle.click();await q('#phrase-done').click();
  await f.fill('omw');await k.press('Space');assert.equal(await f.inputValue(),'omw ');
  await f.fill('地址');await k.press('Space');assert.equal(await f.inputValue(),'上海市 ');
  await open(q);await rows.first().getByText('启用').click();
  await rows.last().getByText('删除').click();await k.press('Escape');
  await p.reload();await p.waitForSelector('body[data-ready]');
  await open(q);assert.equal(await rows.count(),1);
  assert.equal(await toggle.getAttribute('aria-pressed'),'true');
  await q('#phrase-done').click();
  await f.fill('omw');await k.press('Space');assert.equal(await f.inputValue(),'在路上 ');
  await open(q);await toggle.click();await q('#phrase-done').click();
  await f.fill('omw');await k.press('Space');assert.equal(await f.inputValue(),'omw ');
});

await test(async (p,k,f,q)=>{
  await open(q);await add(q,'omw','我在路上');await add(q,'地址','上海市');await add(q,';t','🪐');
  await q('#phrases-toggle').click();await q('#phrase-done').click();
  await f.fill('🪐 好，omw');await k.press('Space');
  assert.equal(await f.inputValue(),'🪐 好，我在路上 ');
  assert.equal(await f.evaluate(n=>n.selectionStart),'🪐 好，我在路上 '.length);
  await k.press('Control+z');assert.equal(await f.inputValue(),'🪐 好，omw');
  assert.equal(await f.evaluate(n=>n.selectionStart),'🪐 好，omw'.length);
  await k.press('Control+Shift+z');assert.equal(await f.inputValue(),'🪐 好，我在路上 ');
  await f.fill('');await k.type(';t!');assert.equal(await f.inputValue(),'🪐!');
  await f.fill('`x` omw');await k.press('Space');assert.equal(await f.inputValue(),'`x` 我在路上 ');
  for(const text of ['Zoomw','Omw','id-omw','test@omw','https://local/omw',
    '    omw','`omw','`x omw','```js\nomw','~~~\nomw','[a](omw',
    '---\nname: omw','$x + omw','x $$ y omw','\\(x omw','\\[x omw','<code> omw']){
    await f.fill(text);await k.press('Space');
    assert.equal(await f.inputValue(),text+' ',text);
  }
  await f.fill('omwXYZ');await f.evaluate(n=>n.setSelectionRange(3,3));await k.press('Space');
  assert.equal(await f.inputValue(),'omw XYZ');
  await f.fill('omwXYZ');await f.evaluate(n=>n.setSelectionRange(3,6));await k.press('Space');
  assert.equal(await f.inputValue(),'omw ');
  await f.fill('地址');
  assert.deepEqual(await f.evaluate(n=>{
    const event=(kind='insertText',ime=false)=>n.dispatchEvent(new InputEvent('beforeinput',
      {inputType:kind,bubbles:true,cancelable:true,data:' ',isComposing:ime}));
    const tests=[event('insertFromPaste'),event('insertReplacementText'),event('insertText',true)];
    n.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
    tests.push(event());
    n.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));
    tests.push(event());
    return tests;
  }),[true,true,true,true,true]);
  assert.equal(await f.inputValue(),'地址');
  await k.press('Space');assert.equal(await f.inputValue(),'上海市 ');
  await f.fill('地址');
  // Firefox delivers keyboard.insertText('。') through a noncancelable
  // composition. Only a plain, cancelable insertText is an expansion trigger.
  assert.equal(await f.evaluate(n=>{
    n.dispatchEvent(new KeyboardEvent('keydown',{key:'。',bubbles:true}));
    return n.dispatchEvent(new InputEvent('beforeinput',
      {inputType:'insertText',data:'。',bubbles:true,cancelable:true}));
  }),false);
  assert.equal(await f.inputValue(),'上海市。');
  await q('#source').click();await f.fill('omw');await k.press('Space');
  assert.equal(await f.inputValue(),'omw ');
});

await test(async(p,k,f,q)=>{
  await p.evaluate(()=>localStorage.setItem('rillmark.phrases.v1','{"enabled":true,"items":[null]}'));
  await p.reload();await p.waitForSelector('body[data-ready]');
  await open(q);
  assert.equal(await q('#phrases-toggle').getAttribute('aria-pressed'),'false');
  await add(q,'词组','字'.repeat(480));
  assert.ok(await q('#phrases').evaluate(n=>n.scrollWidth<=n.clientWidth+1));
  await p.evaluate(()=>localStorage.setItem('rillmark.phrases.v1','{"enabled":false,"items":[]}'));
  await q('#phrases-toggle').click();
  await q('#phrases').waitFor({state:'hidden'});
  await open(q);assert.equal(await q('#phrase-list li').count(),0);
  await k.press('Escape');
},{width:360,height:550});

await test(async(p,k,f,q)=>{
  await open(q);await add(q,'omw','在路上');
  await q('#phrases-toggle').click();await q('#phrase-done').click();
  await p.evaluate(async()=>{
    const source='\ufeffomw\r\n\r\n~~~js\nomw\n~~~\n\n'+'tail\n\n'.repeat(360000);
    await webOpen(new File([source],'长篇.md'));
    await flow.jump({page:0,offset:3},undefined,true);
  });
  await p.waitForFunction(()=>state.large&&active?.field?.value==='omw');
  await f.focus();await f.evaluate(n=>n.setSelectionRange(3,3));await k.press('Space');
  assert.equal(await f.inputValue(),'在路上 ');
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&pageEdits.size===0);
  assert.equal(await f.inputValue(),'omw');
  assert.equal(await f.evaluate(n=>n.selectionStart),3);
  await k.press('Escape');
  await q('#paper pre code').click();
  await f.evaluate(n=>n.setSelectionRange(n.value.indexOf('omw')+3,n.value.indexOf('omw')+3));
  await k.press('Space');
  assert.equal(await f.inputValue(),'~~~js\nomw \n~~~');
});
console.log('Local phrases · explicit enable, storage, IME boundaries, literal contexts and single undo OK');
