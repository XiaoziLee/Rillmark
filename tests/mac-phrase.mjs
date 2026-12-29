import assert from 'node:assert/strict';
import {test} from './browser.mjs';

async function desktop(p,q,platform='MacIntel'){
  await p.addInitScript(platform=>{
    Object.defineProperty(navigator,'platform',{value:platform});
    window.outbox=[];
    window.ipc={postMessage:s=>outbox.push(JSON.parse(s))};
  },platform);
  await p.reload();await q('body[data-ready]').waitFor();
  await reply(p,{type:'opened',name:'临时稿.md',text:'',documentId:7});
}
const select=(f,a,z)=>f.evaluate((n,[a,z])=>{n.focus();n.setSelectionRange(a,z,'backward')},[a,z]);
const reply=(p,data)=>p.evaluate(x=>rillNative(x),data);
const menu=p=>reply(p,{type:'menu',command:'system-phrase'});
const sent=p=>p.evaluate(()=>outbox.filter(r=>r.op==='systemPhrase'));
const suggestion={type:'systemPhrase',serial:1,documentId:7,value:'正在路上 🌱'};

await test(async (p,k,f,q)=>{
  await desktop(p,q);
  const text='🌿 提醒，omw 好',a=text.indexOf('omw');
  const box=q('#mac-phrase'),lookup=q('#phrase-lookup'),apply=q('#phrase-apply');
  await f.fill(text);await select(f,a,a+3);
  await q('#view').click();await q('#system-phrase').click();
  assert.equal(await box.locator('mark').innerText(),'omw');
  assert.deepEqual(await sent(p),[]);
  await lookup.click();
  assert.deepEqual(await sent(p),[{op:'systemPhrase',key:'omw',documentId:7,serial:1}]);
  await reply(p,{...suggestion,documentId:9});await reply(p,{...suggestion,serial:9});
  assert.ok(await lookup.isDisabled()&&await apply.isDisabled());
  await reply(p,suggestion);
  assert.equal(await box.locator('output').innerText(),suggestion.value);
  assert.equal(await f.inputValue(),text);
  await apply.click();await box.waitFor({state:'detached'});
  assert.equal(await f.inputValue(),text.replace('omw',suggestion.value));
  await k.press('Control+z');
  assert.deepEqual(await f.evaluate(n=>[n.value,n.selectionStart,n.selectionEnd,n.selectionDirection]),
    [text,a,a+3,'backward']);
  await k.press('Control+Shift+z');
  assert.equal(await f.inputValue(),text.replace('omw',suggestion.value));
  assert.ok(!await p.evaluate(()=>JSON.stringify(localStorage).includes('正在路上')));
},{width:360,height:520});

await test(async(p,k,f,q)=>{
  await desktop(p,q);
  const box=q('#mac-phrase'),lookup=q('#phrase-lookup'),apply=q('#phrase-apply');
  for(const text of ['`omw`','[x](omw)','$omw$','https://host/omw','omwXYZ','text-omw','omw@example.org']){
    const pos=text.indexOf('omw');
    await f.fill(text);await select(f,pos,pos+3);await menu(p);
    assert.equal(await box.count(),0,text);
  }
  await f.fill('omw');await select(f,0,3);
  await f.evaluate(n=>n.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true})));
  await menu(p);assert.equal(await box.count(),0);
  await f.evaluate(n=>n.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true})));
  await k.press('Control+/');await select(f,0,3);await menu(p);
  assert.equal(await box.count(),0);assert.deepEqual(await sent(p),[]);
  await k.press('Control+/');await f.fill('地址');await select(f,0,2);
  await menu(p);await lookup.click();await k.press('Escape');
  await box.waitFor({state:'detached'});
  await reply(p,suggestion);assert.equal(await f.inputValue(),'地址');
  await menu(p);
  for(const [i,value] of [undefined,'','地址','x\ny','a'.repeat(513)].entries()){
    await lookup.click();await reply(p,{...suggestion,serial:i+2,value});
    assert.ok(await apply.isDisabled());
  }
  await lookup.click();await reply(p,{...suggestion,serial:7,value:'<img src=1> & '+'文'.repeat(300)});
  assert.equal(await box.locator('img').count(),0);
  assert.ok(await box.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
  await f.evaluate(n=>n.setSelectionRange(1,1));
  await apply.click();assert.ok(await apply.isDisabled());assert.equal(await f.inputValue(),'地址');
  await reply(p,{type:'opened',name:'另一个.md',text:'其他',documentId:8});
  await box.waitFor({state:'detached'});await reply(p,suggestion);
  assert.equal(await p.evaluate(()=>serialized()),'其他');
},{width:360,height:520});

await test(async(p,k,f,q)=>{
  await q('#view').click();assert.equal(await q('#system-phrase').count(),0);
  await desktop(p,q,'Win32');
  await q('#view').click();assert.equal(await q('#system-phrase').count(),0);
  await k.press('Escape');await f.fill('omw');await select(f,0,3);await menu(p);
  assert.equal(await q('#mac-phrase').count(),0);assert.deepEqual(await sent(p),[]);
});
console.log('macOS phrase queries require a single prose selection, confirm before editing and undo as one command');
