import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  const text='资料 ==重点== 文字';
  await f.fill(text);await f.evaluate(n=>n.setSelectionRange(3,9,'backward'));
  const open=()=>k.press('Control+,');
  const search=q('#preferences input[type=search]');
  await open();
  await search.waitFor();
  assert.equal(await search.evaluate(n=>n===document.activeElement),true);
  assert.deepEqual(await q('#preferences nav button').allTextContents(),['通用','文件','编辑器','图片','Markdown','导出','外观']);
  for(const [i,id] of ['focus-mode','new-line-ending','pair-bracket','picture-prefix','syntax-legacy','pref-done','zoom-options'].entries()){
    await q('#preferences nav button').nth(i).click();
    assert.ok(await q('#'+id).isVisible(),id);
    assert.equal(await q('#preferences .pref-group:visible').count(),1);
    assert.ok(await q('#preferences .pref-content').evaluate(n=>n.scrollWidth<=n.clientWidth+1));
  }
  await search.fill('公式');assert.ok(await q('#syntax-physics').isVisible());
  assert.ok(await q('#new-line-ending').isHidden());
  assert.ok(await q('#syntax-highlight').isHidden());
  if(process.env.RILLMARK_PREF_SNAPSHOT)await p.screenshot({path:'target/preferences.png'});
  await search.fill('不存在的项目');assert.ok(await q('.pref-empty').isVisible());
  await k.press('Escape');assert.ok(await q('#zoom-options').isVisible());
  await search.fill('高亮');await q('#syntax-highlight').click();
  assert.equal(await q('#syntax-highlight').getAttribute('aria-pressed'),'true');
  await q('#pref-done').click();
  assert.deepEqual(await f.evaluate(n=>[n.value,document.activeElement===n,n.selectionStart,n.selectionEnd,n.selectionDirection]),[text,true,3,9,'backward']);
  await q('#view').click();
  assert.equal(await q('#syntax-highlight').getAttribute('aria-pressed'),'true');
  await q('#preferences-open').click();
  await q('#preferences nav button').nth(3).click();
  await q('#picture-prefix').click();await k.press('Escape');
  assert.equal(await q('#view-panel').count(),0);
  await q('#view').click();
  assert.equal(await q('#picture-prefix').getAttribute('aria-pressed'),'true');
  await k.press('Escape');await open();
  await q('#preferences nav button').nth(5).click();
  await q('#preferences button').filter({hasText:'HTML 导出设置'}).click();
  await q('#html-settings[open]').waitFor();
  assert.equal(await q('#view-panel').count(),0);
  await k.press('Escape');
  await open();
  await q('#preferences nav button').nth(6).click();
  await q('#local-themes').click();await q('#theme-library[open]').waitFor();
  assert.equal(await q('#view-panel').count(),0);
  await k.press('Escape');
  await open();await q('#preferences nav button').nth(2).click();
  await q('#proof-open').click();await q('#proof[open]').waitFor();
  assert.equal(await q('#view-panel').count(),0);
});
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.ipc={postMessage:()=>{}}});
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(()=>rillNative({type:'menu',command:'preferences'}));
  await q('#preferences[open]').waitFor();
  for(const [i,id] of [[1,'autosave-options'],[3,'copy-images-on-insert'],[4,'syntax-alerts'],[6,'zoom-options']]){
    await q('#preferences nav button').nth(i).click();
    assert.ok(await q('#'+id).isVisible(),id);
    assert.ok(await q('#preferences .pref-content').evaluate(n=>n.scrollWidth<=n.clientWidth+1),id);
  }
  const rect=await q('#preferences').boundingBox();
  assert.ok(rect.x>=0&&rect.x+rect.width<=360&&rect.y>=0&&rect.y+rect.height<=560);
  await k.press('Escape');
  assert.equal(await q('#view-panel').count(),0);
},{width:360,height:560});
console.log('Shared preference groups, live search, directed selection, export settings and narrow native panel OK');
