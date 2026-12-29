import {test} from './browser.mjs';
import assert from 'node:assert/strict';

const receive=(p,data)=>p.evaluate(msg=>rillNative(msg),data);
const menu=p=>receive(p,{type:'menu',command:'check-grammar'});
async function desktop(p,q,platform='MacIntel'){
  await p.addInitScript(platform=>{
    Object.defineProperty(navigator,'platform',{value:platform});
    window.outbox=[];
    window.ipc={postMessage:s=>outbox.push(JSON.parse(s))};
  },platform);
  await p.reload();await q('body[data-ready]').waitFor();
  await receive(p,{type:'opened',name:'示例.md',text:'',documentId:15});
}
const sent=p=>p.evaluate(()=>outbox.filter(x=>x.op==='checkGrammar'));
const select=(f,a,z)=>f.evaluate((n,[a,z])=>{n.focus();n.setSelectionRange(a,z,'backward')},[a,z]);
const quote='🪴. I has a plant.',start=quote.indexOf('has');
const issue={start,end:start+3,description:'Check the verb',suggestions:['have','has','have','had','a\nb']};
const message={type:'grammarResult',serial:1,documentId:15,status:'issues',issues:[issue]};

await test(async(p,k,f,q)=>{
  await desktop(p,q);
  const box=q('#mac-grammar'),check=q('#grammar-check'),apply=q('#grammar-apply');
  const prefix='保留 🌏 ',suffix=' 以及这一句',source=prefix+quote+suffix;
  await f.fill(source);await select(f,prefix.length,prefix.length+quote.length);
  await q('#view').click();await q('#check-grammar').click();
  assert.equal(await box.locator('p').innerText(),quote);
  assert.deepEqual(await sent(p),[]);
  const lang=box.locator('select');
  assert.equal(await lang.inputValue(),'auto');
  await lang.selectOption('en-US');await check.click();
  assert.deepEqual(await sent(p),[{op:'checkGrammar',documentId:15,text:quote,serial:1,lang:'en-US'}]);
  await receive(p,{...message,serial:2});await receive(p,{...message,documentId:16});
  assert.ok(await check.isDisabled()&&await apply.isDisabled());
  const errors=[{...issue,start:1,end:2},{...issue,start:-1},{...issue,end:41},{...issue,start:0.5}];
  await receive(p,{...message,issues:[...errors,issue]});
  const choices=box.locator('section button');
  assert.deepEqual(await choices.allTextContents(),['have','had']);
  assert.equal(await box.locator('section b').textContent(),'has');
  await choices.last().click();await choices.first().click();
  assert.equal(await box.locator('p mark').innerText(),'have');
  assert.ok(await box.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
  assert.equal(await f.inputValue(),source);
  await apply.click();await box.waitFor({state:'detached'});
  assert.equal(await f.inputValue(),source.replace('has','have'));
  await k.press('Control+z');
  assert.deepEqual(await f.evaluate(n=>[n.value,n.selectionStart,n.selectionEnd,n.selectionDirection]),
    [source,prefix.length,prefix.length+quote.length,'backward']);
  await k.press('Control+Shift+z');assert.equal(await f.inputValue(),source.replace('has','have'));
},{width:360,height:520});

await test(async(p,k,f,q)=>{
  await desktop(p,q);
  const box=q('#mac-grammar'),check=q('#grammar-check'),apply=q('#grammar-apply');
  const sample='I has a plant.';
  for(const s of ['`I has a plant.`','$I has a plant.$','<code> I has a plant.','[a](I has a plant.)']){
    const a=s.indexOf(sample);
    await f.fill(s);await select(f,a,a+sample.length);await menu(p);assert.equal(await box.count(),0,s);
  }
  for(const s of ['a\nb','a | b','x * y','a'.repeat(513),'a@example.org','\\(text\\)']){
    await f.fill(s);await select(f,0,s.length);await menu(p);assert.equal(await box.count(),0,s);
  }
  assert.deepEqual(await sent(p),[]);
  await f.fill(quote);await select(f,0,quote.length);await menu(p);await check.click();
  await k.press('Escape');await box.waitFor({state:'detached'});await receive(p,message);
  assert.equal(await f.inputValue(),quote);
  await menu(p);await check.click();
  await box.locator('select').selectOption('fr-FR');await receive(p,{...message,serial:2});
  assert.equal(await box.locator('section button').count(),0);assert.ok(await check.isEnabled());
  await check.click();await receive(p,{...message,serial:3,status:'none'});
  assert.match(await box.locator('output').innerText(),/未标出/);assert.ok(await apply.isDisabled());
  await check.click();
  await receive(p,{...message,serial:4,issues:[{...issue,suggestions:[],description:'<img src="x">'}]});
  assert.equal(await box.locator('img').count(),0);assert.match(await box.locator('output').innerText(),/自行修改/);
  await check.click();await receive(p,{...message,serial:5});await box.locator('section button').first().click();
  await f.evaluate(n=>n.setSelectionRange(0,0));await apply.click();
  assert.equal(await f.inputValue(),quote);assert.ok(await apply.isDisabled());
  await receive(p,{type:'opened',name:'现在.md',text:'其他',documentId:16});
  await box.waitFor({state:'detached'});await receive(p,message);
  assert.equal(await p.evaluate(()=>serialized()),'其他');
});

await test(async(p,k,f,q)=>{
  await q('#view').click();assert.equal(await q('#check-grammar').count(),0);
  await desktop(p,q,'Win32');await f.fill(quote);await select(f,0,quote.length);await menu(p);
  assert.equal(await q('#mac-grammar').count(),0);
  assert.deepEqual(await sent(p),[]);
});
console.log('Explicit macOS grammar selection, UTF-16 boundaries, inert explanations, stale replies, undo and redo');
