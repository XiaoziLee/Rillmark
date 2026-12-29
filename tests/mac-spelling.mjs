import assert from 'node:assert/strict';
import {test} from './browser.mjs';

const mac=async(p,q,platform='MacIntel')=>{
  await p.addInitScript(platform=>{
    Object.defineProperty(navigator,'platform',{value:platform});
    window.outbox=[];
    window.ipc={postMessage:text=>outbox.push(JSON.parse(text))};
  },platform);
  await p.reload();await q('body[data-ready]').waitFor();
};
const select=(f,a,z=a)=>f.evaluate((el,[a,z])=>{
  el.focus();el.setSelectionRange(a,z,'backward');
},[a,z]);
const sent=p=>p.evaluate(()=>outbox.filter(x=>x.op==='spellWord'));
const reply=(p,info)=>p.evaluate(v=>rillNative(v),info);
const menu=p=>reply(p,{type:'menu',command:'spell-word'});
const suggestion={type:'spellWord',documentId:7,serial:1,status:'issue',language:'en',
  suggestions:['spelling','two words','<i>','speling','spelling','spewing']};

await test(async(p,k,f,q)=>{
  const network=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())});
  await mac(p,q);
  const source='🦀 **speling** [Note](draft.md) 尾段',at=source.indexOf('speling');
  await reply(p,{type:'opened',name:'私密.md',size:0,text:'',documentId:7});
  await f.fill(source);await select(f,at,at+7);
  await q('#view').click();await q('#spell-word').click();
  const check=q('#mac-check'),apply=q('#mac-apply'),box=q('#mac-spelling');
  const options=box.locator('section button');
  assert.equal(await box.locator('mark').innerText(),'speling');
  await box.locator('select').selectOption('en-US');
  assert.deepEqual(await sent(p),[]);
  await check.click();
  assert.deepEqual(await sent(p),[{op:'spellWord',documentId:7,serial:1,word:'speling',lang:'en-US'}]);
  assert.ok(await check.isDisabled());
  await reply(p,{...suggestion,documentId:6});await reply(p,{...suggestion,serial:2});
  assert.equal(await options.count(),0);
  await reply(p,suggestion);
  assert.deepEqual(await options.allTextContents(),['spelling','spewing']);
  assert.ok(await apply.isDisabled());
  assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await options.first().click();
  assert.equal(await f.inputValue(),source);
  await apply.click();
  assert.equal(await f.inputValue(),source.replace('speling','spelling'));
  await k.press('Control+z');
  assert.equal(await f.inputValue(),source);
  assert.deepEqual(await f.evaluate(e=>[e.selectionStart,e.selectionEnd,e.selectionDirection]),
    [at,at+7,'backward']);
  await k.press('Control+Shift+z');
  assert.equal(await f.inputValue(),source.replace('speling','spelling'));
  assert.ok(await f.evaluate(e=>!e.spellcheck));
  assert.deepEqual(network,[]);
},{width:340,height:475});

await test(async(p,k,f,q)=>{
  await mac(p,q);
  await reply(p,{type:'opened',name:'测试.md',size:0,text:'',documentId:7});
  const source='`code` $math$ [link](draft.md) foo@example.com https://site.org 仓库 speling langauge';
  const box=q('#mac-spelling'),check=q('#mac-check'),apply=q('#mac-apply');
  await f.fill(source);
  await select(f,source.indexOf('speling')+2);
  await f.evaluate(el=>el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true})));
  await menu(p);assert.equal(await box.count(),0);
  await f.evaluate(el=>el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true})));
  await k.press('Control+/');await select(f,source.indexOf('speling')+2);
  await menu(p);assert.equal(await box.count(),0);
  await k.press('Control+/');
  for(const token of ['code','math','draft','foo','site','仓库','speling langauge','peling']){
    const a=source.indexOf(token);assert.ok(a>=0);
    await select(f,a,a+token.length);await menu(p);
    assert.equal(await box.count(),0,token);
  }
  assert.deepEqual(await sent(p),[]);
  const caret=source.indexOf('speling')+2;
  await select(f,caret);await menu(p);await check.click();
  await box.locator('select').selectOption('fr-FR');
  await reply(p,suggestion);
  assert.equal(await box.locator('section button').count(),0);
  await check.click();
  await reply(p,{...suggestion,serial:2,status:'unavailable'});
  assert.match(await box.locator('output').textContent(),/语言暂不可用/);
  await k.press('Escape');await box.waitFor({state:'detached'});
  assert.deepEqual(await f.evaluate(e=>[e.selectionStart,e.selectionEnd]),[caret,caret]);
  await menu(p);await check.click();
  await reply(p,{...suggestion,serial:3,status:'ok'});
  assert.match(await box.locator('output').textContent(),/未发现/);
  await check.click();await reply(p,{...suggestion,serial:4});
  await box.locator('section button').first().click();
  await f.evaluate(e=>{e.value+=' changed'});
  await apply.click();assert.ok(await apply.isDisabled());
  assert.equal(await f.inputValue(),source+' changed');
  await reply(p,{type:'opened',name:'新稿.md',size:6,text:'second',documentId:8});
  await reply(p,{...suggestion,serial:4});
  assert.equal(await p.evaluate(()=>serialized()),'second');
  await box.waitFor({state:'detached'});
});

await test(async(p,k,f,q)=>{
  await q('#view').click();assert.equal(await q('#spell-word').count(),0);
  assert.equal(await q('#proof-open').count(),1);
  await mac(p,q,'Win32');
  await q('#view').click();assert.equal(await q('#spell-word').count(),0);
  assert.equal(await q('#proof-open').count(),1);
  await k.press('Escape');await f.fill('speling');await select(f,1);
  await menu(p);assert.equal(await q('#mac-spelling').count(),0);
  assert.deepEqual(await sent(p),[]);
});
