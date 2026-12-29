import {test} from './browser.mjs';
import assert from 'node:assert/strict';

const choices=['docx','odt','rtf','epub','pptx','revealjs','latex','rst','org','mediawiki','dokuwiki','textile',
  'opml','plain','gfm','commonmark','markdown'];
await test(async(p,k,f,q)=>{
  await q('#export').click();
  assert.equal(await q('#export-document').count(),0);
  await k.press('Escape');
  await p.addInitScript(()=>{
    window.outgoing=[];
    window.ipc={postMessage:raw=>outgoing.push(JSON.parse(raw))};
  });
  const network=[];
  p.on('request',r=>{if(/^https?:/.test(r.url())) network.push(r.url());});
  await p.reload();
  await q('body[data-ready]').waitFor();
  const reply=info=>p.evaluate(info=>window.rillNative(info),info);
  const sent=()=>p.evaluate(()=>outgoing.filter(msg=>msg.op==='exportDocument'));
  const open=async()=>{await q('#export').click();await q('#export-document').click();};
  const box=q('#convert-settings');
  const format=box.locator('select[name=format]');
  const submit=box.locator('button[type=submit]');
  await reply({type:'opened',name:'原件.md',documentId:14,text:''});
  await open();
  assert.match(await q('#toast').innerText(),/非空/);
  await q('#source').click();
  const source='---\nfilters: [ignored.lua]\n---\n\n# 书名\n\n修改中\n\n![图](https://example.invalid/photo.jpg)';
  await f.fill(source);
  await open();
  assert.deepEqual(await format.locator('option').evaluateAll(list=>list.map(el=>el.value)),choices);
  assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await k.press('Escape');
  assert.deepEqual(await sent(),[]);
  for (const id of choices) {
    await open();
    await format.selectOption(id);
    const note=box.locator('.convert-reveal');
    assert.equal(await note.isVisible(),id==='revealjs');
    if(id==='revealjs')assert.match(await note.innerText(),/HTML.*空格键.*全部链接/);
    await submit.click();
    assert.deepEqual((await sent()).at(-1),{op:'exportDocument',format:id,text:source,documentId:14});
    await reply({type:'conversion',message:'已转换 '+id});
    assert.equal(await q('#toast').textContent(),'已转换 '+id);
  }
  assert.equal((await sent()).length,choices.length);
  assert.ok(await p.evaluate(()=>dirty&&state.raw&&!switching));
  assert.equal(await f.inputValue(),source);
  await q('#save').click();
  await reply({type:'conversion',message:'未找到 Pandoc，请安装在系统默认位置后再试。'});
  assert.match(await q('#toast').innerText(),/未找到 Pandoc/);
  assert.ok(await p.evaluate(()=>dirty&&pendingSave!==null));
  await reply({type:'cancelled'});
  await open();
  await reply({type:'opened',documentId:15,name:'另一个.md',text:'另一个'});
  assert.ok(await box.isHidden());
  assert.equal((await sent()).length,choices.length);
  assert.deepEqual(network,[]);
},{width:340,height:490});
