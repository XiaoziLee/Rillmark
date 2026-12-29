import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.outbox=[];window.ipc={postMessage:t=>outbox.push(JSON.parse(t))}});
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=info=>p.evaluate(x=>rillNative(x),info);
  await q('#workspace').click();
  const name='图[一] #2(附).md';
  await reply({type:'folder',name:'写作',root:true,key:'r',entries:[
    {name,key:'target',folder:false},
    {name:'章节',key:'dir',folder:true,entries:[{name:'当前.md',key:'cur',folder:false}]}
  ]});
  const target=q('.workspace-file').filter({hasText:name});
  await target.click({button:'right'});
  await q('#folder-actions button').filter({hasText:'插入链接'}).click();
  assert.match(await q('#toast').innerText(),/起点/);
  assert.equal(await f.inputValue(),'');
  await q('.workspace-folder').click();
  await q('[title="章节/当前.md"]').click();
  await reply({type:'opened',entryKey:'cur',name:'当前.md',text:'正文内容\n\n第二段'});
  await target.dragTo(q('#paper p').last());
  const value=()=>p.evaluate(()=>state.text);
  const dest='../'+encodeURIComponent('图[一] #2')+'%28'+encodeURIComponent('附')+'%29.md';
  assert.ok((await value()).includes('[图\\[一\\] #2(附)]('+dest+')'),await value());
  assert.ok((await value()).startsWith('正文内容\n\n'));
  await q('#paper [data-document]').click();
  assert.equal(await p.evaluate(()=>outbox.at(-1).key),'target');
  await reply({type:'cancelled'});
  await k.press('Control+z');assert.equal(await value(),'正文内容\n\n第二段');
  await q('#source').click();
  await f.evaluate(el=>el.setSelectionRange(1,4));
  await target.click({button:'right'});
  await q('#folder-actions button').filter({hasText:'插入链接'}).click();
  assert.ok((await value()).startsWith('正文内容[图'));
  await k.press('Control+z');assert.equal(await value(),'正文内容\n\n第二段');
})
