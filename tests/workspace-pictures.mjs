import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {test} from './browser.mjs';
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';
const name='图 [海] (1).png',source='上段\n\n下段',raw='![图 \\[海\\] (1)](<../素材/'+name+'>)';
async function show(q,visible=true){
  await q('#workspace-exclude').click();
  await q('#workspace-pictures').selectOption(visible?'show':'hide');
  await q('#folder-visibility button[type=submit]').click();
}
const dir=await mkdtemp(join(tmpdir(),'rill-tree-'));
try{
  for(const folder of ['正文','素材'])await mkdir(join(dir,folder));
  await writeFile(join(dir,'正文','甲.md'),source);
  for(const file of [name,'.不可见.png','忽略.svg'])await writeFile(join(dir,'素材',file),Buffer.from(png,'base64'));
  await test(async(p,k,f,q)=>{
    const pick=p.waitForEvent('filechooser');await q('#workspace').click();await (await pick).setFiles(dir);
    const item=path=>q('#workspace-tree').getByTitle(path,{exact:true});
    await item('正文').click();await item('正文/甲.md').click();
    assert.equal(await item('素材').count(),0);
    await show(q);await item('素材').click();
    const tile=q('.workspace-picture'),box=q('#workspace-picture');
    assert.equal(await tile.count(),1);
    assert.equal(await tile.getAttribute('title'),'素材/'+name);
    await tile.click();
    await box.locator('img').waitFor();
    assert.equal(await box.locator('img').evaluate(async n=>{await n.decode();return n.naturalWidth}),1);
    assert.equal(await box.locator('small').innerText(),'../素材/'+name);
    await box.getByText('插入图片').click();
    const value=()=>p.evaluate(()=>state.text);
    assert.ok((await value()).includes(raw),await value());
    await q('#paper img').waitFor();
    await k.press('Control+z');assert.equal(await value(),source);
    await tile.dragTo(q('#paper p').last());
    assert.ok((await value()).startsWith('上段\n\n')&&(await value()).includes(raw),await value());
    await k.press('Control+z');assert.equal(await value(),source);
    await q('#view').click();await q('#readonly-mode').click();
    await tile.click({button:'right'});await box.locator('img').waitFor();
    assert.ok(await box.getByText('插入图片').isDisabled());
    await k.press('Escape');assert.equal(await value(),source);
    await q('#workspace-exclude').click();
    await q('#folder-visibility textarea').fill('素材/*.png');
    await q('#folder-visibility [type=submit]').click();
    assert.equal(await tile.count(),0);
    await q('#workspace-exclude').click();
    await q('#folder-visibility textarea').fill('');
    await q('#folder-visibility [type=submit]').click();
    assert.equal(await tile.count(),1);
    await q('#workspace-modes button').last().click();
    assert.equal(await tile.count(),0);assert.equal(await q('.workspace-file').count(),1);
    await q('#workspace-quick').click();
    await p.waitForFunction(()=>document.querySelectorAll('#quick-open [role=option]').length===1);
    await k.press('Escape');
    assert.equal(await value(),source);
  });
}finally{await rm(dir,{recursive:true,force:true})}

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.messages=[];window.ipc={postMessage:raw=>messages.push(JSON.parse(raw))}});
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=data=>p.evaluate(data=>rillNative(data),data);
  const photo={picture:true,folder:false,name:'图.png'};
  await q('#workspace').click();
  await reply({type:'folder',root:true,key:'r',name:'资料',entries:[{name:'甲.md',folder:false,key:'a'}],
    pictures:[photo],picturesTruncated:true});
  await q('.workspace-file').click();
  await reply({type:'opened',entryKey:'a',name:'甲.md',documentId:1,text:source});
  await show(q);
  assert.match(await q('#workspace-note').innerText(),/1,024/);
  const tile=q('.workspace-picture');
  assert.equal(await p.evaluate(()=>messages.filter(x=>x.op==='image').length),0);
  await tile.click({modifiers:['Shift']});
  const image=await p.evaluate(()=>messages.find(m=>m.op==='image'));
  assert.equal(image.path,'./图.png');
  await reply({type:'opened',entryKey:'b',name:'乙.md',documentId:2,text:'新文'});
  await reply({type:'image',path:image.path,url:'data:image/png;base64,'+png});
  assert.equal(await q('#workspace-picture').count(),0);
  assert.equal(await p.evaluate(()=>state.text),'新文');
  assert.equal(await p.evaluate(()=>messages.filter(m=>m.op==='openEntry'||m.op==='newWindow').length),1);
  assert.deepEqual(await p.evaluate(photo=>{
    const root={entries:[],pictures:[photo]};
    const changed=mergeFolder(root,{entries:[],pictures:[{...photo,name:'新.png'}]});
    return [changed,root.pictures[0].name,mergeFolder(root,{entries:[],pictures:root.pictures})];
  },photo),[true,'新.png',false]);
});
console.log('Tree-only images, on-demand preview, insert, drag, undo, read-only, hidden paths and document switching OK');
