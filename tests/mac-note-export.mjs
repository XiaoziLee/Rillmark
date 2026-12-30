import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:raw=>sent.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const tex='\\frac{(1+(x-1)^2)^2}{2}';
  const text='\ufeff🌊 [^draft] River[^bend] and Moon[^bend].\r\n\r\n[^bend]: **Bright** $'+tex+'$.\r\n\r\n    Sea.\n';
  await p.evaluate(text=>{
    state.inline=true;
    rillNative({type:'opened',documentId:32,name:'River.md',text});
  },text);
  assert.deepEqual(await q('#paper .footnote-ref').allTextContents(),['draft','bend','bend']);
  await q('aside.footnote strong').click();
  assert.equal(await q('.inline-sheet button.footnote-back').count(),2);
  const before=await f.inputValue();
  const inspect=async root=>{
    assert.equal(await root.locator('.mac-definition,.mac-note,.mac-note-head,.inline-sheet,button').count(),0);
    assert.deepEqual(await root.locator('a.footnote-ref').allTextContents(),['1','1']);
    assert.equal(await root.locator('#rm-note-1 p').count(),2);
    assert.equal(await root.locator('#rm-note-1 .rm-frac-parens').count(),2);
    assert.equal(await root.locator('a.footnote-back').count(),2);
    assert.ok((await root.textContent()).includes('[^draft]'));
    assert.ok(await root.evaluate(root=>[...root.querySelectorAll('a.footnote-ref,a.footnote-back')].every(link=>{
      const target=root.querySelector(link.getAttribute('href'));
      return target&&target.getAttribute('role')===(link.matches('.footnote-ref')?'doc-footnote':'doc-noteref');
    })));
  };
  await p.evaluate(()=>dispatchEvent(new Event('beforeprint')));
  await inspect(q('#print-document'));
  await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
  for(const format of ['export-html','export-plain']){
    await p.evaluate(()=>sent.length=0);
    await p.evaluate(()=>rillNative({type:'menu',command:'mac-html'}));
    await q('#html-settings [name=directFormat]').selectOption(format);
    await q('#html-settings [name=applyAndExport]').click();
    await p.waitForFunction(()=>sent.some(m=>m.op==='exportHtml'));
    const html=await p.evaluate(()=>sent.find(m=>m.op==='exportHtml').html);
    const copy=await p.context().browser().newPage();
    try{
      await copy.setContent(html);
      await inspect(copy.locator('body'));
      await copy.locator('#rm-noteref-1-2').click();
      await copy.locator('#rm-note-1 .footnote-back').last().click();
      assert.equal(await copy.evaluate(()=>location.hash),'#rm-noteref-1-2');
    }finally{await copy.close()}
  }
  assert.equal(await f.inputValue(),before);
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
});
console.log('Mac print and HTML use numbered back links, keep unresolved source literal and exclude live controls');
