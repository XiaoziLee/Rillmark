import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const fence=target=>'~~~mermaid\ngraph LR\nA[起点] -->'+target+'\n~~~';
const first=fence(' B[初稿]'),final=fence(' B[校对完成]');
const intro='## 图表接缝\n\n';
const dos=s=>s.replaceAll('\n','\r\n');
const row='abcdefghijklmnop '.repeat(6)+'\r\n\r\n';
// Split the diagram in the middle of a label, with a second diagram more
// than 2 MiB away. Moving between them must use independent mounted runs.
const n=65536-3-Buffer.byteLength(dos(intro+first.slice(0,first.indexOf('起点'))))-1;
const prefix='\ufeff'+row.repeat(Math.floor((n-4)/row.length))+'a'.repeat((n-4)%row.length)+'\r\n\r\n';
const source=prefix+dos(intro+first+'\n\n')+row.repeat(23000)+dos('## 远端\n\n'+fence(' B[远端标签]')+'\n');
await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(11000);
  const file=p.waitForEvent('filechooser');await q('#open').click();
  await (await file).setFiles({name:'跨页图表.md',mimeType:'text/markdown',buffer:Buffer.from(source)});
  await p.waitForFunction(()=>state.large);
  await q('#outline').click();await q('#outline-pin').click();
  const headings=q('.outline-title');
  const go=async title=>{
    await headings.filter({hasText:title}).click();
    await q('#paper h2').filter({hasText:title}).waitFor();
  };
  const chart=q('.diagram-flow'),toggle=q('.diagram-toggle');
  const verify=async name=>{
    await chart.waitFor();
    assert.equal(await chart.count(),1);
    assert.equal(await q('.diagram-view').count(),1);
    assert.equal(await q('.diagram-options').count(),1);
    assert.equal(await q('.diagram-export').count(),1);
    assert.equal(await chart.locator('.diagram-edge').count(),1);
    assert.equal(await chart.locator('.diagram-node').count(),2);
    assert.ok((await chart.textContent()).includes(name));
  };
  await go('图表接缝');
  await verify('初稿');
  await chart.locator('text').first().click();
  assert.equal(await f.inputValue(),first);
  await f.fill(fence(''));
  assert.equal(await q('.diagram-error').count(),1);
  assert.equal(await chart.count(),0);
  assert.equal(await q('.diagram-export').count(),0);
  const burst=await f.evaluate((el,edits)=>edits.map(value=>{
    el.value=value;
    el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText'}));
    return [document.querySelectorAll('.diagram-flow').length,document.querySelectorAll('.diagram-error').length];
  }),[first,fence(''),fence(' B[复查]'),fence(''),final]);
  assert.deepEqual(burst,[[1,0],[0,1],[1,0],[0,1],[1,0]]);
  await toggle.click();
  assert.equal(await f.inputValue(),final);
  assert.equal(await chart.count(),0);
  await toggle.click();await verify('校对完成');
  await k.press('Escape');
  await verify('校对完成');

  const wheel=async distance=>{
    await q('#scroll').hover();
    await p.mouse.wheel(0,distance);
    await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(done)))));
  };
  for(let i=0;i<16&&await chart.count();i++)await wheel(465);
  assert.equal(await chart.count(),0,'the edited diagram should have unmounted');
  for(let i=0;i<16&&!(await chart.count());i++)await wheel(-465);
  await verify('校对完成');
  await go('远端');await verify('远端标签');
  await toggle.click();assert.equal(await chart.count(),0);
  await go('图表接缝');
  await q('pre code.language-mermaid').waitFor();
  assert.equal(await toggle.getAttribute('aria-pressed'),'false');
  assert.equal(await q('.diagram-view').count(),0);
  assert.equal(await q('pre code.language-mermaid').textContent(),'graph LR\nA[起点] --> B[校对完成]\n');
  await toggle.click();await verify('校对完成');
  await go('远端');await verify('远端标签');
  await go('图表接缝');await verify('校对完成');
  const saved=p.waitForEvent('download');await q('#save').click();
  const bytes=await readFile(await (await saved).path());
  assert.ok(bytes.equals(Buffer.from(source.replace(dos(first),dos(final)))));
},{width:1180,height:790});
console.log('Diagram correction at a UTF-8 seam, rapid edits, real wheel eviction, remote toggle, remount and byte preservation OK');
