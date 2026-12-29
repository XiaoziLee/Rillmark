import {test} from './browser.mjs';
import assert from 'node:assert/strict';
for(const large of [false,true])await test(async(p,k,f,q)=>{
  await p.evaluate(async large=>{
    const head='🌏 [**文末**][sec] 与 [星球][]、![示意][图]、`[sec]`。\n\n';
    const masked='~~~md\n'+(large?'x'.repeat(140000)+'\n':'')+'[sec]: #代码示例\n~~~\n\n';
    const body='段落\n\n'.repeat(large?345000:4500);
    const end='[sec]: #结尾\n\n[星球]: <星球 起源.md> "题名"\n\n[图]: chart.png\n\n# 结尾';
    await webOpen(new File([head,masked,body,end],'测试.md'));
  },large);
  const link=q('#paper a[data-heading="结尾"]');
  await link.waitFor({timeout:20000});
  assert.equal(await link.textContent(),'文末');
  assert.equal(await link.locator('strong').count(),1);
  assert.equal(await q('a[data-document]').first().getAttribute('title'),'题名');
  assert.equal(await q('#paper code').first().textContent(),'[sec]');
  assert.equal(await q('#paper .image-missing').first().count(),1);
  assert.deepEqual(await p.evaluate(()=>[state.large,dirty,pageEdits.size]),[large,false,0]);
  await link.click();
  await p.waitForFunction(()=>document.querySelector('#paper h1')?.textContent.includes('结尾'),null,{timeout:20000});
  await p.evaluate(()=>flow.jump({page:0,offset:0},undefined,false));
  await link.waitFor();
  await p.evaluate(()=>loadFile({name:'新稿.md',text:'[文末][sec]'}));
  assert.equal(await link.count(),0);
});
await test(async(p,k,f,q)=>{
  await p.evaluate(async()=>{
    const line='[点击][甲]\n\n';
    const padding='x'.repeat(65536-new TextEncoder().encode(line+'[甲]').length-2);
    await webOpen(new File([line,padding,'\n\n[甲]',': #第一次\n\n# 第一次\n\n','行\n\n'.repeat(700000)],'边界.md'));
  });
  await q('#paper a[data-heading="第一次"]').waitFor({timeout:20000});
  await p.evaluate(()=>flow.jump({page:1,offset:2}));
  assert.match(await f.inputValue(),/第一次/);
  await f.fill('[甲]: #第二次');await k.press('Escape');
  await p.evaluate(()=>flow.jump({page:0,offset:0},undefined,false));
  await q('#paper a[data-heading="第二次"]').waitFor({timeout:20000});
  await k.press('Control+z');await p.waitForFunction(()=>!pageEdits.size);
  await p.evaluate(()=>flow.jump({page:0,offset:0},undefined,false));
  await q('#paper a[data-heading="第一次"]').waitFor({timeout:20000});
});
await test(async(p,k,f,q)=>{
  await p.evaluate(async()=>{
    await webOpen(new File(['[前言][here]\n\n[here]: #引言\n\n# 引言\n\n','abc\n\n'.repeat(520000)],'近处定义.md'));
    const store=flow.store,fetch=store.fetch;
    window.referenceReads=[];
    store.fetch=(i,n,...rest)=>{referenceReads.push(i+n);return fetch(i,n,...rest)};
  });
  await q('a[data-heading="引言"]').first().waitFor();
  await p.waitForFunction(()=>!!referenceIndex.select('[here]'));
  assert(await p.evaluate(()=>referenceReads.length>0&&Math.max(...referenceReads)<=8));
  await p.evaluate(async()=>{
    await webOpen(new File(['[旧][X]\n\n','ab\n\n'.repeat(600000),'[X]: #不应出现'],'旧稿.md'));
    const store=flow.store,fetch=store.fetch;
    store.fetch=async(i,n,...rest)=>{
      if(n===4)await new Promise(resolve=>window.releaseReferenceRead=resolve);
      return fetch(i,n,...rest);
    };
  });
  await p.waitForFunction(()=>typeof releaseReferenceRead==='function');
  await p.evaluate(()=>{loadFile({name:'新.md',text:'[旧][X]'});releaseReferenceRead()});
  await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.deepEqual(await p.evaluate(()=>[state.text,dirty,document.querySelectorAll('#paper a').length]),['[旧][X]',false,0]);
});
console.log('Out-of-window links and images, fenced examples, cross-page definitions, edit invalidation and undo');
