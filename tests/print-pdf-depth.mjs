import assert from 'node:assert/strict';
import {test,browserType} from './browser.mjs';
import {settings,printPDF,pdfTool} from './print-pdf.js';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(15000);
  const web=await settings(q);
  assert.equal(await web('pdfDepth').count(),0);
  await k.press('Escape');
  await p.addInitScript(()=>{
    window.mails=[];
    window.ipc={postMessage:raw=>{
      const data=JSON.parse(raw);
      if(data.op==='print'||data.op==='pdfCopy')mails.push(data);
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const source='# Start\n\n## Pair\n\n#### DeepNote\n\n## Pair\n\n###### LastTitle\n\nBODYMARK';
  const open=text=>p.evaluate(text=>rillNative({type:'opened',name:'随笔.md',text,documentId:9}),text);
  await open(source);
  const options=async()=>{
    const field=await settings(q);
    await q('#print-fields summary').click();
    assert.equal(await field('pdfDepth').count(),1);
    return field;
  };
  const apply=()=>q('#print-settings [type=submit]').click();
  const preview=async(depth,targets)=>{
    await p.evaluate(()=>{window.mails=[]});
    await q('#export').click();await q('#print').click();
    await p.waitForFunction(()=>mails.some(m=>m.op==='print'));
    const anchor='#print-document a[href^="urn:rillmark:print:"]';
    const links=await q(anchor).evaluateAll(items=>items.map(item=>[item.parentElement.tagName,item.href]));
    assert.deepEqual(links.map(item=>item[0]),targets);
    assert.equal(await q('#print-document :is(h1,h2,h4,h6)').count(),5);
    if(browserType.name()==='chromium'){
      const {pdf,body}=await printPDF(p,'depth-'+depth,1);
      const urls=pdfTool('pdfinfo',['-url','-'],pdf)?.toString();
      if(urls)for(const [,href] of links)assert.ok(urls.includes(href));
      if(body)assert.match(body[0],/DeepNote[\s\S]*LastTitle[\s\S]*BODYMARK/);
    }
    await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
    await q('#export').click();await q('#print-pdf-copy').click();
    const {plan}=await p.evaluate(()=>mails.at(-1));
    assert.equal(plan.fields.author,'作者');
    assert.deepEqual(links.map(item=>item[1]),targets.map((_,i)=>'urn:rillmark:print:'+plan.stamp+':'+i));
    return plan;
  };
  let field=await options();
  assert.ok(await field('pdfDepth').isDisabled());
  assert.equal(await field('pdfDepth').inputValue(),'6');
  await field('pdfCopy').check();await field('pdfDepth').selectOption('2');
  await field('author').fill('作者');await apply();
  const plan=await preview(2,['H1','H2','H2']);
  assert.deepEqual(plan.headings,[{level:1,title:'Start'},{level:2,title:'Pair'},{level:2,title:'Pair'}]);
  field=await options();
  assert.equal(await field('pdfDepth').inputValue(),'2');
  await field('pdfDepth').selectOption('1');await field('cancel').click();
  assert.ok(await p.evaluate(()=>printPdf.available()));
  field=await options();
  assert.equal(await field('pdfDepth').inputValue(),'2');
  await field('pdfDepth').selectOption('0');await apply();
  assert.ok(!await p.evaluate(()=>printPdf.available()));
  assert.deepEqual((await preview(0,['ARTICLE'])).headings,[]);
  field=await options();await field('pdfDepth').selectOption('1');await apply();
  // Ignore limits on omitted bookmarks without skipping any printed text.
  const guarded=await p.evaluate(()=>{
    const article=document.createElement('article');
    article.innerHTML='<h1>章节</h1><h3>'+'字'.repeat(1400)+'</h3>';
    printPdf.prepare(article,{title:'标题'});
    return [printPdf.available(),article.querySelectorAll('a').length,article.querySelector('h3').textContent.length];
  });
  assert.deepEqual(guarded,[true,1,1400]);
  field=await options();await field('resetOptions').click();
  assert.equal(await field('pdfDepth').inputValue(),'6');
  assert.ok(await field('pdfDepth').isDisabled());
  await field('cancel').click();
  await open('第二份');
  await p.setViewportSize({width:335,height:520});
  field=await options();
  assert.equal(await field('pdfDepth').inputValue(),'6');
  assert.ok(await field('pdfDepth').isDisabled());
  assert.ok(await q('#print-settings').evaluate(box=>box.scrollWidth<=box.clientWidth));
  await k.press('Escape');
  assert.ok(!await p.evaluate(()=>printPdf.available()));
});
console.log('Desktop PDF bookmarks select headings or metadata only without dropping text, with per-document reset');
