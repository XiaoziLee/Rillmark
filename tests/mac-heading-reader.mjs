import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:raw=>sent.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const text='\ufeffRiver at **dawn**\r\n=====\r\n\r\nTwo paths\nunder the 🌟\r\n-----\n\n### Sun **rise** ###\r\n\r\nEnd\n';
  const open=text=>p.evaluate(text=>rillNative({type:'opened',text,name:'River.md',documentId:33}),text);
  await open(text);
  const inspect=async root=>{
    assert.deepEqual(await root.locator('h1,h2,h3').allTextContents(),['River at dawn','under the 🌟','Sun rise']);
    assert.equal(await root.locator('p').first().textContent(),'Two paths');
    assert.deepEqual(await root.locator('strong').allTextContents(),['dawn','rise']);
  };
  await inspect(q('#paper'));
  const outline=()=>p.evaluate(()=>rillNative({type:'menu',command:'mac-outline'}));
  await outline();
  await q('.outline-title').nth(2).waitFor();
  assert.deepEqual(await q('.outline-title').allTextContents(),['River at dawn','under the 🌟','Sun rise']);
  await q('.outline-title').nth(1).click();
  assert.equal(await p.evaluate(()=>state.text.indexOf('under')===blocks.find(b=>b.html?.includes('<h2>')).start),true);
  await p.evaluate(()=>dispatchEvent(new Event('beforeprint')));
  await inspect(q('#print-document'));
  await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
  await p.evaluate(()=>rillNative({type:'menu',command:'mac-html'}));
  await q('#html-settings [name=directFormat]').selectOption('export-plain');
  await q('#html-settings [name=applyAndExport]').click();
  await p.waitForFunction(()=>sent.some(m=>m.op==='exportHtml'));
  const html=await p.evaluate(()=>sent.find(m=>m.op==='exportHtml').html);
  const copy=await p.context().browser().newPage();
  try{await copy.setContent(html);await inspect(copy.locator('body'))}
  finally{await copy.close()}
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);

  // The large-file outline scans physical pages independently of the
  // preview. A title may begin on one page and end on the next.
  const head='Two paths\nunder the 🌟\n--';
  const prefix='R'.repeat(65536-head.length-2)+'\n\n';
  await open(prefix+head+'-\n\n'+'岸\n\n'.repeat(45000));
  await q('.flow-run').first().waitFor();
  if(!await q('.outline-list').isVisible())await outline();
  await p.waitForFunction(()=>document.querySelector('.outline-title')?.textContent==='under the 🌟');
  await q('.outline-title').first().click();
  await q('#paper h2').first().waitFor();
  assert.equal(await q('#paper h2').first().textContent(),'under the 🌟');
  assert.equal(await p.evaluate(()=>dirty),false);
});
console.log('Mac Setext headings agree in the reader, outline, print, exported HTML and across a dense scan boundary');
