import assert from 'node:assert/strict';
import {test} from './browser.mjs';

for(const {label,edited,automatic,pages=16,wide=true} of [
  // Swapping 16 exact ASCII pages fits (2 MiB inclusive). Either an added
  // column or a wider unsaved value in the same page crosses the limit.
  {label:'右移当前列',wide:false},
  {label:'右移当前列',edited:true},
  {label:'在右侧插入列'},
  {label:'删除当前列',pages:18,automatic:true}
])await test(async(p,k,_f,q)=>{
  p.setDefaultTimeout(16000);
  await p.addInitScript(()=>{
    window.writes=[];
    window.ipc={postMessage:s=>{
      const req=JSON.parse(s);
      if(req.op==='readWindow'){
        const {documentId,id,first,count}=req;
        Promise.all(Array.from({length:count},(_,i)=>readWebPage(source,first+i))).then(
          pages=>rillNative({type:'windowData',id,documentId,pages}));
      }
      if(['liveSavePages','savePages'].includes(req.op))writes.push(req);
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(async n=>{
    const row=s=>s.padEnd(254,' ')+'\r\n';
    const text=row('| A | B | C |')+row('| --- | --- | --- |')+
      row('| one | two | three |').repeat(n*256-3)+'\r\n'+'x'.repeat(2400000);
    window.source=new File([text],'整列预算.md');
    rillNative({type:'opened',documentId:1,liveSave:true,liveUndo:true,...await readWebPage(source,0)});
    await flow.jump({page:0,offset:512},undefined,false);
  },pages);
  await p.waitForFunction(()=>!flow.reading&&!paper.hasAttribute('data-context-pending'));
  await p.evaluate(()=>{
    const at=state.text.indexOf('| one |');
    draw(at+2,at+2,{fragmentRow:at,col:1,still:true});
  });
  const input=q('.table-fragment input:focus');
  assert.equal(await input.inputValue(),'two');
  if(edited)await input.fill('字词🌿');
  const before=await p.evaluate(()=>JSON.stringify(sortedPatches()));
  async function open(){
    await k.press('Shift+F10');
    await q('.grid-menu').getByText(label,{exact:true}).click();
    const dialog=q('#stream-grid-columns');
    const confirm=dialog.locator('button:not([autofocus])');
    await dialog.locator('button:not([autofocus]):enabled,button[hidden]').waitFor({state:'attached'});
    const notice=await dialog.locator('output').textContent();
    assert.ok(await confirm.isEnabled(),notice);
    assert.equal(/2 MiB.*32 个区段.*手动或自动保存后可能无法撤销.*备份/.test(notice),wide,notice);
    assert.equal(await p.evaluate(()=>document.activeElement.textContent),'取消');
    return confirm;
  }
  await open();await k.press('Escape');
  assert.equal(await input.inputValue(),edited?'字词🌿':'two');
  assert.deepEqual(await p.evaluate(()=>[JSON.stringify(sortedPatches()),writes.length]),[before,0]);
  await (await open()).click();
  await p.waitForFunction(()=>!pageBusy&&!flow.reading);
  await p.evaluate(auto=>saveFile(false,!!auto),automatic);
  assert.deepEqual(await p.evaluate(()=>[writes.length,writes[0]?.op,writes[0]?.patches.length,
    writes[0]?.history[0]?.length??0,pendingSave?.automatic]),
    [1,'liveSavePages',pages,wide?0:pages,!!automatic]);
});
console.log('Long column confirmations compare the actual undo footprint with manual and automatic saves');
