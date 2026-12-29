import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// Capture the actual detached print projection instead of asking the system
// driver to lay out thousands of pages. The title count used to reject it
// before one page of printable content was produced.
await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(20000);
  await p.evaluate(async()=>{
    const file=new File(['# 首章\n\n[最后一项](#重名-11999)\n\n',
      ('<!-- '+'a'.repeat(32760)+' -->\n\n').repeat(65),
      '## 重名\n\n'.repeat(12000),'末段'], '长目录.md');
    await webOpen(file);
  });
  await k.press('Control+End');
  await p.waitForFunction(()=>active?.field?.value==='末段');
  await k.insertText('未保存');
  const result=await p.evaluate(async()=>{
    const owner=flow.store,previous=JSON.stringify([...pageEdits]);
    let output;
    await streamPrint(article=>{
      const h=article.querySelectorAll('h1,h2'),link=article.querySelector('a');
      const href=link.getAttribute('href');
      output={count:h.length,first:h[0].textContent,last:h[h.length-1].textContent,
        href,target:href==='#'+h[h.length-1].id,tail:article.lastElementChild.textContent,
        leaked:!!article.querySelector('[data-heading],[data-path],[data-document]')};
    });
    return {output,error:document.querySelector('#toast').textContent,
      stable:!pageBusy&&flow.store===owner&&dirty&&JSON.stringify([...pageEdits])===previous};
  });
  assert.deepEqual(result.output,{count:12001,first:'首章',last:'重名',
    href:'#rm-section-12001',target:true,tail:'末段未保存',leaked:false},result.error);
  assert.ok(result.stable);
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  const linked=await p.evaluate(async()=>{
    const old=sectionNumbers.mode();
    try{
      sectionNumbers.set('tree');
      const buffer=printBuffer(),writer=streamHtml('样例','',buffer.write,true,()=>{},false,true);
      const chunks=['[toc]\n\n# 雪与 **雨**\n\n[重复](#雪与-雨-1) [错误](#无)\n\n',
        '### 雪与 雨\n\n[toc]\n\n[资料](../private.md)\n'];
      chunks.forEach(text=>writer.inspect({text}));
      writer.prepare();
      for(const text of chunks)await writer.project({text});
      await writer.footer();
      const article=buffer.article();
      const view=selector=>Array.from(article.querySelectorAll(selector),n=>n.textContent.trim());
      const links=selector=>Array.from(article.querySelectorAll(selector),n=>n.getAttribute('href'));
      return {headings:view('h1,h3'),toc:view('.doc-toc a'),body:links('p a'),
        leaked:/private\.md|data-(?:heading|path|document|rm-print-toc)/.test(article.innerHTML)};
    }finally{sectionNumbers.set(old)}
  });
  const titles=['1\u00a0雪与 雨','1.1\u00a0雪与 雨'];
  assert.deepEqual(linked,{headings:titles,toc:[...titles,...titles],body:['#rm-section-2',null,null],leaked:false});
  const caps=await p.evaluate(()=>{
    const error=(body,n)=>{
      const buffer=printBuffer(1024*1024,n);
      buffer.write(body);
      try{buffer.article();return ''}catch(err){return err.message}
    };
    const marker='<div data-rm-print-toc></div>',title='<h2>章节</h2>';
    return [error(marker+title,2),error(marker.repeat(121)+title.repeat(100),150000)];
  });
  assert.match(caps[0],/容量/);
  assert.match(caps[1],/目录过长/);
});
console.log('Large print projection accepts more than 12,000 headings, internal links and unsaved tail text');
