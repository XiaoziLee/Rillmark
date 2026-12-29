import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.outgoing=[];
    window.ipc={postMessage:raw=>outgoing.push(JSON.parse(raw))};
  });
  await p.reload();
  await q('body[data-ready]').waitFor();
  const source='# 短文\n\nHello world\n第二行\n\n1. 嵌套\n   - 列表';
  await p.evaluate(text=>window.rillNative({type:'opened',name:'文稿.md',documentId:20,text}),source);
  const open=async()=>{await q('#export').click();await q('#export-document').click();};
  const box=q('#convert-settings');
  const field=(key,value)=>box.locator('[name="'+key+'"]'+(value?'[value="'+value+'"]':''));
  const submit=box.locator('button[type=submit]');
  const sent=()=>p.evaluate(()=>outgoing.filter(x=>x.op==='exportDocument'));
  for (const format of ['gfm','markdown','commonmark']) {
    await open();
    await field('format').selectOption(format);
    assert.ok(await field('wrap','none').isChecked());
    assert.ok(await field('eol','native').isChecked());
    assert.ok(await field('columns').isDisabled());
    await field('wrap','auto').check();
    await field('columns').fill('19');
    const before=(await sent()).length;
    await submit.click();
    assert.equal((await sent()).length,before);
    await field('columns').fill('96');
    await field('tabStop').fill('8');
    await field('eol','crlf').check();
    await field('ascii').check();
    assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth));
    await submit.click();
    assert.deepEqual((await sent()).at(-1),{op:'exportDocument',format,text:source,documentId:20,
      settings:{markdown:{wrap:'auto',columns:96,tabStop:8,eol:'crlf',ascii:true}}});
  }
  await open();
  await field('format').selectOption('gfm');
  await field('wrap','auto').check();
  await field('columns').fill('0');
  await field('tabStop').fill('10');
  await field('format').selectOption('rtf');
  await submit.click();
  assert.deepEqual((await sent()).at(-1),{op:'exportDocument',format:'rtf',text:source,documentId:20});
  await open();
  await field('format').selectOption('markdown');
  await field('wrap','preserve').check();
  await field('eol','lf').check();
  await submit.click();
  assert.deepEqual((await sent()).at(-1).settings.markdown,
    {wrap:'preserve',columns:72,tabStop:4,eol:'lf',ascii:false});
  assert.ok(await p.evaluate(text=>!dirty&&state.text===text,source));
},{width:335,height:500});
