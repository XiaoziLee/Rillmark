import assert from 'node:assert/strict';
import {test,browserType} from './browser.mjs';
import {settings,pdfTool} from './print-pdf.js';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(15000);
  // A web-only page must neither collect a recipe nor offer a broken menu action.
  await settings(q);
  assert.equal(await q('input[name=pdfCopy]').count(),0);
  await k.press('Escape');
  await p.addInitScript(()=>{
    window.mails=[];
    window.ipc={postMessage:async raw=>{
      const {op,id,first,count,documentId,...data}=JSON.parse(raw);
      if(op==='readWindow'){
        const pages=await readWebPages(window.file,first,count);
        rillNative({type:'windowData',id,documentId,pages});
      }
      if(op==='readHeadings'){
        const headings=[];
        let {scanner}=data;
        for(let page=first;page<first+count;page++){
          const {text,next}=await readWebPage(window.file,page);
          const rows=call({op:'scanHeadings',page,text,scanner,last:next===file.size});
          headings.push(...rows.headings);scanner=rows.scanner;
        }
        rillNative({type:'headingData',id,documentId,headings,scanner,next:first+count});
      }
      if(op==='print'||op==='pdfCopy')mails.push({op,documentId,...data});
    }};
  });
  await p.reload();
  await p.waitForSelector('body[data-ready]');
  const regular=text=>p.evaluate(text=>rillNative({type:'opened',name:'春.md',text,documentId:9}),text);
  const available=async()=>{
    await q('#export').click();
    const visible=await q('#print-pdf-copy').isVisible();
    await k.press('Escape');
    return visible;
  };
  const apply=async(enabled,save=true)=>{
    const field=await settings(q);
    await q('#print-fields summary').click();
    await field('pdfCopy').setChecked(enabled);
    await field('creator').fill('排版社');
    await field('yaml').check();
    await field('cover').check();
    if(save)await q('#print-settings [type=submit]').click();
    else await field('cancel').click();
  };
  const print=async(chapter=false)=>{
    await p.evaluate(()=>{window.mails=[]});
    await q('#export').click();
    if(chapter){
      await q('#print-chapter').click();
      await q('#chapter-picker select').selectOption('2');
      await q('#chapter-picker [type=submit]').click();
    }else await q('#print').click();
    await p.waitForFunction(()=>mails.some(m=>m.op==='print'));
    assert.equal(await p.evaluate(()=>mails.length),1);
    const anchors=await q('#print-document a[href^="urn:rillmark:print:"]').evaluateAll(
      nodes=>nodes.map(node=>[node.href,node.getAttribute('aria-hidden'),node.textContent]));
    if(anchors.length&&browserType.name()==='chromium'){
      const pdf=await p.pdf({preferCSSPageSize:true,printBackground:true});
      const links=pdfTool('pdfinfo',['-url','-'],pdf)?.toString();
      if(links)for(const [href] of anchors)assert.ok(links.includes(href),href);
    }
    await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
    return anchors;
  };
  const finish=async()=>{
    await q('#export').click();
    await q('#print-pdf-copy').click();
    const result=await p.evaluate(()=>mails.at(-1));
    assert.equal(result.op,'pdfCopy');
    assert.match(result.plan.stamp,/^[a-f0-9]{32}$/);
    assert.deepEqual(Object.keys(result.plan.fields).sort(),['author','creator','keywords','subject','title']);
    assert.equal(await q('#print-document').count(),0);
    return result;
  };
  const header='\ufeff---\r\ntitle: 城市 🪐\r\nauthor: 小赵\r\nsubject: 散文\r\ntags: [杭州,桂花]\r\nprivate: 不应发出\r\n---\r\n\r\n';
  const opening='# **杭州**\n\n### [桂花](https://example.org)\n\n';
  await regular(header+opening);
  await apply(true,false);
  assert.deepEqual(await print(),[]);
  assert.ok(!await available());
  await apply(true);
  const links=await print();
  const first=await finish();
  assert.equal(first.documentId,9);
  assert.deepEqual(first.plan.fields,{title:'城市 🪐',subject:'散文',author:'小赵',creator:'排版社',keywords:'杭州、桂花'});
  assert.deepEqual(first.plan.headings,[{level:1,title:'杭州'},{level:3,title:'桂花'}]);
  assert.deepEqual(links,[0,1].map(i=>['urn:rillmark:print:'+first.plan.stamp+':'+i,'true','']));
  assert.deepEqual(await finish(),first); // retry if the native dialog was cancelled
  await print();
  assert.notEqual((await finish()).plan.stamp,first.plan.stamp);
  await apply(false);
  assert.ok(!await available());
  assert.deepEqual(await print(),[]);
  await regular('没有标题的短文');
  await apply(true);
  assert.equal((await print()).length,1);
  assert.deepEqual((await finish()).plan.headings,[]);
  await regular('# '+ '字'.repeat(1400));
  await apply(true);
  assert.deepEqual(await print(),[]);
  assert.ok(!await available());
  await p.evaluate(async text=>{
    // Keep each closing delimiter beyond the outline's title storage limit.
    window.file=new File([text+('<!-- '+ '附'.repeat(16000)+' -->\n\n').repeat(48)+
      '# 杭州\n\n## 树下\n\n末尾'], '长文.md');
    const start=await readWebPage(file,0);
    rillNative({...start,type:'opened',documentId:10});
  },header+opening);
  assert.ok(!await available());
  assert.ok(await p.evaluate(()=>state.large));
  await apply(true);
  assert.equal((await print()).length,4);
  const long=await finish();
  assert.equal(long.documentId,10);
  assert.deepEqual(long.plan.fields,first.plan.fields);
  assert.deepEqual(long.plan.headings,[...first.plan.headings,{level:1,title:'杭州'},{level:2,title:'树下'}]);
  assert.equal((await print(true)).length,2);
  assert.deepEqual((await finish()).plan.headings,long.plan.headings.slice(2));
  assert.equal(await p.evaluate(()=>Object.values(localStorage).join('').includes('排版社')),false);
  await regular('新文稿');
  assert.ok(!await available());
  assert.deepEqual(await print(),[]);
});
console.log('PDF copy opt-in, session identity, YAML, whole and chapter print projections OK');
