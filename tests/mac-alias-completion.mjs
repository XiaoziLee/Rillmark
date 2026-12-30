import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const longLabel='[岸](local/'+'reeds/'.repeat(54)+'log.md)';
  const prose='**湖** '+longLabel+' $x_\\alpha$ :joy: ';
  const layout=()=>p.evaluate(()=>{
    const box=projectedCaretBox(active.field),list=document.querySelector('#emoji-list')?.getBoundingClientRect();
    const bounds=scrollPane.getBoundingClientRect();
    return {
      visible:!!box&&!!list,
      origin:document.querySelector('.inline-sheet strong')?.getBoundingClientRect().top,
      ownsFocus:document.activeElement===window.first&&active.field===window.first,
      side:!box||!list?null:list.top>=box.bottom?'below':list.bottom<=box.top?'above':'overlap',
      dy:box&&list&&Math.round(Math.min(Math.abs(box.bottom-list.top),Math.abs(list.bottom-box.top))),
      dx:box&&list&&Math.round(Math.abs(Math.max(6,Math.min(innerWidth-list.width-6,box.left-16))-list.left)),
      fits:list&&list.left>=5&&list.right<=innerWidth-5&&list.top>=bounds.top&&list.bottom<=bounds.bottom
    };
  });
  const frame=()=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))));
  const menu=q('#emoji-list'),sheet=q('.inline-sheet');
  for(const [pre,selector,accept] of [['','strong','Tab'],['### ','h3','Enter'],
      ['> ','blockquote','click'],['> - ','li','Enter'],['- [ ] ','li','Enter']]){
    const text=pre+prose+'末', at=text.length-1;
    await p.evaluate(({text,at})=>{
      loadFile({name:'Sun.md',text});draw(at);window.first=active.field;
    },{text,at});
    await sheet.locator(selector).waitFor();
    const {origin}=await layout();
    for(const key of [':','s','m','i']){
      await k.type(key);await frame();
      const point=await layout();
      assert.ok(point.ownsFocus);
      assert.equal(await sheet.locator(selector).count(),1,pre+key);
      assert.equal(await sheet.locator('math').count(),1);
      assert.equal(await sheet.locator('.inline-alias').textContent(),'😂');
      assert.ok(Math.abs(point.origin-origin)<1);
      if(key!==':'){
        assert.ok(point.visible&&point.fits,JSON.stringify(point));
        assert.equal(point.dy,5);
        assert.ok(point.dx<=1);
        assert.notEqual(point.side,'overlap');
      }
    }
    await k.press('ArrowDown');await k.press('ArrowUp');
    assert.equal(await menu.locator('[aria-selected=true]').getAttribute('title'),':smile:');
    if(accept==='click')await menu.locator('[title=":smile:"]').click();
    else await k.press(accept);
    await frame();
    assert.equal(await menu.count(),0);
    assert.deepEqual(await sheet.locator('.inline-alias').allTextContents(),['😂','😄']);
    assert.equal(await f.inputValue(),text.replace('末',':smile:末'));
    await k.press('Meta+z');await frame();
    assert.equal(await f.inputValue(),text.replace('末',':smi末'));
    assert.equal(await menu.count(),0);
    await k.press('Meta+Shift+z');await frame();
    assert.equal(await f.inputValue(),text.replace('末',':smile:末'));
    assert.equal(await sheet.locator('math').count(),1);
  }
  // In a short window use the space above the actual wrapped text line.
  const text='> **雨** '+'岸'.repeat(180)+' ';
  await p.evaluate(text=>{loadFile({name:'Shore.md',text});draw(text.length);window.first=active.field},text);
  await k.type(':smi');await frame();
  const point=await layout();
  assert.equal(point.side,'above',JSON.stringify(point));
  assert.ok(point.visible&&point.fits&&point.dx<=1&&point.dy===5);
  await k.press('Escape');assert.equal(await menu.count(),0);
  assert.equal(await f.inputValue(),text+':smi');
  assert.equal(await sheet.locator('blockquote strong').textContent(),'雨');
},{width:385,height:445});
console.log('Mac emoji completion follows the typeset caret in headings, tasks, quotes and wrapped link paragraphs');
