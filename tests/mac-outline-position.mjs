import {test} from './browser.mjs';
import assert from 'node:assert/strict';

for(const width of [520,1040])await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const text='# 第一章\n\n## 小节\n\n正在写作';
  const command=command=>p.evaluate(command=>rillNative({type:'menu',command}),command);
  await p.evaluate(text=>{
    rillNative({type:'opened',text,name:'书稿.md',documentId:29});
    draw(text.length);active.field.setSelectionRange(1,3,'backward');
  },text);
  await command('mac-outline');
  const box=selector=>q(selector).boundingBox();
  const outline=await box('#outline-panel'),scroll=await box('#scroll');
  assert.equal(outline.x,0);
  if(width>760){
    assert.equal(scroll.x,outline.width);
    assert.equal(scroll.x+scroll.width,width);
    await command('mac-sidebar');
    const folder=await box('#workspace-panel'),other=await box('#outline-panel'),narrow=await box('#scroll');
    assert.equal(folder.x+folder.width,narrow.x);
    assert.equal(narrow.x+narrow.width,other.x);
    await command('mac-sidebar');
    await q('.mac-outline-title button').click();
  }else{
    assert.equal(outline.y+outline.height,scroll.y);
    assert.ok((await box('.outline-list')).height>=30);
    await k.press('Escape');
  }
  assert.equal(await q('#outline-panel').count(),0);
  await q('#mac-open-outline').click();
  const pop=await box('#outline-panel'),button=await box('#mac-open-outline');
  assert.ok(pop.x<button.x&&pop.y+pop.height<=button.y&&pop.y>=0);
  assert.ok((await box('#editor-header')).y<0);
  await k.press('Escape');
  assert.deepEqual(await f.evaluate(el=>[el===document.activeElement,el.selectionStart,el.selectionEnd,
    el.selectionDirection,serialized(),dirty]),[true,1,3,'backward',text,false]);
},{width,height:width>760?700:380});
console.log('Mac outline, dual panels and footer popover leave the visible editor and its selection intact');
