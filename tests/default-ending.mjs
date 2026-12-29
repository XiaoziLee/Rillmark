import {test} from './browser.mjs';
import assert from 'node:assert/strict';

for (const [platform,eol] of [['Win32','\r\n'],['MacIntel','\n'],['Linux x86_64','\n']]) {
  await test(async(p,k,f,q)=>{
    await p.addInitScript(os=>{
      Object.defineProperty(navigator,'platform',{value:os});
      Object.defineProperty(navigator,'userAgentData',{value:undefined});
    },platform);
    const reload=async()=>{await p.reload();await q('body[data-ready]').waitFor();};
    await reload();
    await q('#view').click();
    assert.equal(await q('#new-line-auto').getAttribute('aria-pressed'),'true');
    assert.match(await q('#new-line-ending [role=status]').innerText(),eol==='\n'?/使用 LF/:/使用 CRLF/);
    const other=eol==='\n'?'\r\n':'\n';
    await q(other==='\n'?'#new-line-lf':'#new-line-crlf').click();
    await k.press('Escape');
    await q('#source').click();
    await f.fill('甲\n乙');
    assert.equal(await p.evaluate(()=>serialized()),'甲'+eol+'乙');
    await q('#new').click();
    await q('dialog button').last().click();
    await p.waitForFunction(()=>state.text===''&&!state.raw);
    await f.fill('甲\n乙');
    assert.equal(await p.evaluate(()=>serialized()),'甲'+other+'乙');
    await p.evaluate(()=>{downloadMarkdown=blob=>window.downloaded=blob;});
    await q('#save').click();
    assert.equal(await p.evaluate(()=>window.downloaded.text()),'甲'+other+'乙');
    await p.evaluate(()=>loadFile({name:'普通稿.md',text:'未编辑'}));
    await reload();
    await f.fill('甲\n乙');
    assert.equal(await p.evaluate(()=>serialized()),'甲'+other+'乙');
    await p.evaluate(()=>{void webOpen(new File([''],'未命名.md'));});
    await q('dialog button').last().click();
    await p.waitForFunction(()=>state.text==='');
    await f.fill('空文件\n补写');
    assert.equal(await p.evaluate(()=>serialized()),'空文件\n补写');
  },{width:370,height:560});
}

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.outgoing=[];
    window.ipc={postMessage:raw=>outgoing.push(JSON.parse(raw))};
    localStorage.setItem('rillmark.newline','crlf');
  });
  await p.reload();
  await q('body[data-ready]').waitFor();
  const opened=info=>p.evaluate(info=>window.rillNative({type:'opened',name:'未命名.md',text:'',large:false,
    page:0,paged:false,documentId:44,...info}),info);
  const sent=op=>p.evaluate(op=>outgoing.filter(x=>x.op===op).at(-1),op);
  await opened({});
  await f.evaluate(el=>{
    const data=new DataTransfer();
    data.setData('text/html','<p>甲</p><p>乙</p>');data.setData('text/plain','甲\r\n乙');
    const event=new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true});
    // Firefox can replace constructor-supplied transfers with an empty one.
    if(!event.clipboardData?.getData('text/html'))Object.defineProperty(event,'clipboardData',{value:data});
    el.dispatchEvent(event);
  });
  assert.equal(await p.evaluate(()=>state.text),'甲\n\n乙');
  await p.evaluate(()=>flushDraft());
  assert.equal((await sent('draft')).text,'甲\r\n\r\n乙');
  await q('#export').click();await q('#export-document').click();
  await q('#convert-settings select[name=format]').selectOption('gfm');
  await q('#convert-settings button[type=submit]').click();
  assert.equal((await sent('exportDocument')).text,'甲\n\n乙');
  await q('#save-as').click();
  assert.equal((await sent('saveAs')).text,'甲\r\n\r\n乙');
  await p.evaluate(()=>window.rillNative({type:'saved',name:'新名字.md'}));
  await q('#view').click();await q('#new-line-lf').click();await k.press('Escape');
  assert.equal(await p.evaluate(()=>serialized()),'甲\r\n\r\n乙');
  await opened({name:'恢复副本.md',recovered:true,text:'\ufeff甲\r\n\r乙\n尾'});
  assert.equal(await p.evaluate(()=>serialized()),'\ufeff甲\r\n\r乙\n尾');
  await q('#view').click();await q('#new-line-crlf').click();await k.press('Escape');
  for(const info of [{size:0},{imported:true},{recovered:true}]) {
    await opened(info);
    await f.fill('甲\n乙');
    assert.equal(await p.evaluate(()=>serialized()),'甲\n乙');
  }
});
