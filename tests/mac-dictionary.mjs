import assert from 'node:assert/strict';
import {test} from './browser.mjs';

async function host(p,q,platform='MacIntel'){
  await p.addInitScript(platform=>{
    Object.defineProperty(navigator,'platform',{value:platform,configurable:true});
    window.queue=[];
    window.ipc={postMessage:raw=>queue.push(JSON.parse(raw))};
  },platform);
  await p.reload();await q('body[data-ready]').waitFor();
}
const select=(f,start,end)=>f.evaluate((el,[a,z])=>{
  el.focus();el.setSelectionRange(a,z,'backward');
},[start,end]);
const reply=(p,info)=>p.evaluate(value=>rillNative(value),info);
const menu=p=>reply(p,{type:'menu',command:'lookup-definition'});
const requests=p=>p.evaluate(()=>queue.filter(msg=>msg.op==='lookupDefinition'));
const command='#prose-menu [data-action=lookup-definition]';
const result={type:'definition',status:'ok',documentId:12,serial:1,
  text:'<img src="https://never.invalid/image"> 词典正文<script>window.ran=true</script>'};

await test(async(p,k,f,q)=>{
  const network=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())});
  await host(p,q);
  const source='私密🔑 上海 港口',at=source.indexOf('上海');
  await reply(p,{type:'opened',name:'稿件.md',size:0,text:'',documentId:12});
  await f.fill(source);await select(f,at,at+2);
  assert.deepEqual(await requests(p),[]);
  await menu(p);
  const box=q('#mac-dictionary'),status=box.locator('output');
  assert.equal(await box.locator('strong').innerText(),'上海');
  assert.deepEqual(await requests(p),[{op:'lookupDefinition',documentId:12,serial:1,term:'上海'}]);
  await reply(p,{...result,documentId:18});await reply(p,{...result,serial:2});
  assert.equal(await status.getAttribute('aria-busy'),'true');
  await reply(p,result);
  assert.equal(await status.textContent(),result.text);
  assert.equal(await box.locator('script,img,a').count(),0);
  assert.equal(await p.evaluate(()=>window.ran),undefined);
  await reply(p,{...result,text:'重复结果'});
  assert.equal(await status.textContent(),result.text);
  assert.ok(await box.evaluate(n=>n.scrollWidth<=n.clientWidth));
  await k.press('Escape');await box.waitFor({state:'detached'});
  assert.deepEqual(await f.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]),[at,at+2,'backward']);
  assert.equal(await f.inputValue(),source);
  await k.press('Shift+F10');await q(command).click();
  assert.deepEqual((await requests(p)).at(-1),{op:'lookupDefinition',documentId:12,serial:2,term:'上海'});
  await reply(p,result);assert.equal(await status.getAttribute('aria-busy'),'true');
  await reply(p,{...result,serial:2,status:'missing'});
  assert.match(await status.textContent(),/没有找到/);
  await box.locator('button').click();
  assert.equal(await f.inputValue(),source);
  await k.insertText('宁波');assert.equal(await f.inputValue(),source.replace('上海','宁波'));
  await k.press('Control+z');assert.equal(await f.inputValue(),source);
  assert.deepEqual(network,[]);
},{width:365,height:650});

await test(async(p,k,f,q)=>{
  await host(p,q);
  const box=q('#mac-dictionary');
  await reply(p,{type:'opened',name:'A.md',size:0,text:'',documentId:12});
  for(const value of ['','https://invalid.test','邮箱@test.org','x'.repeat(65),'two\nlines']){
    await f.fill(value);await select(f,0,value.length);await menu(p);
    assert.equal(await box.count(),0);
  }
  assert.deepEqual(await requests(p),[]);
  await f.fill('hello world');await select(f,0,11);await menu(p);
  assert.equal((await requests(p))[0].term,'hello world');
  await reply(p,{...result,status:'restricted'});
  assert.match(await box.locator('output').innerText(),/关闭网络/);
  await k.press('Escape');await menu(p);
  await reply(p,{type:'opened',name:'B.md',size:0,text:'',documentId:13});
  await reply(p,{...result,serial:2});
  assert.equal(await box.count(),0);
  assert.equal(await f.inputValue(),'');
});

await test(async(p,k,f,q)=>{
  for(const platform of [null,'Linux x86_64','Win32']){
    if(platform)await host(p,q,platform);
    await f.fill('keyboard');await select(f,0,8);
    await k.press('Shift+F10');await q('#prose-menu').waitFor();
    assert.equal(await q(command).count(),0);
    await k.press('Escape');await p.evaluate(()=>executeEditorCommand('lookup-definition'));
    assert.equal(await q('#mac-dictionary').count(),0);
    if(platform)assert.deepEqual(await requests(p),[]);
  }
});
