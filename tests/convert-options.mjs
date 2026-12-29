import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.outgoing=[];
    window.ipc={postMessage:raw=>outgoing.push(JSON.parse(raw))};
  });
  const network=[];
  p.on('request',r=>{if(/^https?:/.test(r.url())) network.push(r.url());});
  await p.reload();
  await q('body[data-ready]').waitFor();
  const source='---\nreference: /local/implicit.docx\ntocDepth: 4\n---\n\n# 正文\n\n## 副标题';
  await p.evaluate(text=>window.rillNative({type:'opened',name:'文稿.md',documentId:48,text}),source);
  const open=async()=>{await q('#export').click();await q('#export-document').click();};
  const box=q('#convert-settings');
  const field=name=>box.locator('[name="'+name+'"]');
  const submit=box.locator('button[type=submit]');
  const sent=()=>p.evaluate(()=>outgoing.filter(x=>x.op==='exportDocument'));
  for (const format of ['docx','pptx','odt','epub','latex','rtf','plain','revealjs']) {
    await open();
    assert.ok(!await field('reference').isChecked()&&!await field('toc').isChecked());
    assert.ok(await field('tocDepth').isDisabled());
    await field('reference').check();
    await field('toc').check();
    await field('tocDepth').fill('7');
    const before=(await sent()).length;
    await submit.click();
    assert.equal((await sent()).length,before);
    await field('tocDepth').fill('2');
    await field('format').selectOption(format);
    const reference=['docx','pptx','odt'].includes(format), toc=!['pptx','plain','revealjs'].includes(format);
    assert.equal(await field('reference').isVisible(),reference);
    assert.equal(await field('tocDepth').isVisible(),toc);
    if (reference) assert.ok((await box.locator('.convert-style p').innerText()).includes('.'+format));
    assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth));
    await submit.click();
    const settings={};
    if (reference) settings.reference=true;
    if (toc) settings.tocDepth=2;
    assert.deepEqual((await sent()).at(-1),{op:'exportDocument',format,text:source,documentId:48,
      ...(reference||toc?{settings}:{})});
  }
  await open();
  await field('reference').check();
  await k.press('Escape');
  assert.equal((await sent()).length,8);
  assert.ok(await p.evaluate(text=>!dirty&&state.text===text,source));
  assert.deepEqual(network,[]);
},{width:345,height:490});
