import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  const text=Array.from({length:220},(_,i)=>
    (i%10?'### ':'# ')+(i%10===3?'重复':String(i))+'\n\n'+'内容\n\n'.repeat(4)).join('');
  await f.fill(text);await k.press('Escape');
  await q('#outline').click();await q('#outline-pin').click();
  const panel=q('#outline-panel'),list=q('.outline-list');
  const marker=q('.outline-title[aria-current]');
  const here=async title=>{
    await p.waitForFunction(title=>document.querySelector('.outline-title[aria-current]')?.textContent===title,title);
  };
  const scroll=i=>q('#paper .heading').nth(i).evaluate(el=>el.scrollIntoView({block:'start'}));
  const editor=await q('#scroll').boundingBox(),bar=await panel.boundingBox();
  assert.ok(editor.x+editor.width<=bar.x+1);
  await scroll(194);
  await here('194');
  assert.ok(await list.evaluate(el=>el.scrollTop>0));
  assert.match(await q('.outline-paging span').textContent(),/161–220/);
  await q('#outline-follow').click();
  const top=await list.evaluate(el=>el.scrollTop);
  await scroll(12);
  await p.waitForFunction(()=>!document.querySelector('.outline-title[aria-current]'));
  assert.equal(await list.evaluate(el=>el.scrollTop),top);
  await q('#outline-locate').click();
  await here('12');
  assert.ok(await marker.evaluate(el=>{
    const box=el.getBoundingClientRect(),parent=el.closest('.outline-list').getBoundingClientRect();
    return box.y>=parent.y&&box.bottom<=parent.bottom;
  }));
  await q('#outline-collapse').click();
  await here('10');
  await q('#outline-panel input').fill('不存在');
  await q('#outline-locate').click();
  await here('12');
  assert.equal(await q('#outline-panel input').inputValue(),'');
  await q('#outline-expand').click();
  await q('#outline-follow').click();
  await q('#outline-panel input').fill('重复');
  await q('.outline-title').nth(1).click();
  assert.ok(await panel.isVisible());
  assert.equal(await p.evaluate(()=>state.caret),text.indexOf('### 重复',text.indexOf('### 重复')+1));
  await q('#outline-panel input').fill('');
  await q('#paper .heading').nth(13).click();
  await f.fill('## 新标题');
  await here('新标题');
  assert.equal(await marker.getAttribute('data-level'),'2');
  assert.ok(await f.evaluate(el=>document.activeElement===el));
  await k.press('Escape');
  assert.ok(await panel.isVisible());
  await q('#outline-pin').click();
  await q('#name').click();
  assert.equal(await panel.count(),0);
  assert.ok(!await p.evaluate(()=>document.body.classList.contains('outline-pinned')));
});

await test(async(p,k,f,q)=>{
  await f.fill('# 甲\n\n内容\n\n## 乙\n\n更多');await k.press('Escape');
  await q('#outline').click();await q('#outline-pin').click();
  const panel=await q('#outline-panel').boundingBox();
  const pane=await q('#scroll').boundingBox();
  assert.ok(panel.width<=360&&panel.y+panel.height<=pane.y+1&&pane.height>140);
  await q('.outline-title').last().click();
  assert.ok(await q('#outline-panel').isVisible());
  await q('#source').click();
  assert.equal(await q('#outline-panel').count(),0);
  assert.equal(await f.inputValue(),'# 甲\n\n内容\n\n## 乙\n\n更多');
},{width:360,height:540});

await test(async(p,k,f,q)=>{
  const text='# 第一个\n\n'+'长段正文。'.repeat(160000)+'\n\n## 末尾\n\n正文';
  const chooser=p.waitForEvent('filechooser');
  await q('#open').click();
  await (await chooser).setFiles({name:'长文.md',mimeType:'text/markdown',buffer:Buffer.from(text)});
  await q('.flow-run').first().waitFor();
  await q('#outline').click();await q('#outline-pin').click();
  await q('.outline-title').nth(1).waitFor();
  await q('.outline-title').last().click();
  await q('.heading:focus h2').waitFor();
  assert.ok(await q('#outline-panel').isVisible());
  await q('.heading:focus h2').click();await f.fill('### 改名');
  await p.waitForFunction(()=>document.querySelector('.outline-title[aria-current]')?.textContent==='改名');
  assert.equal(await q('.outline-title[aria-current]').getAttribute('data-level'),'3');
  await k.press('Control+Home');
  await p.waitForFunction(()=>document.querySelector('.outline-title[aria-current]')?.textContent==='第一个');
  await q('.outline-title').last().click();
  await q('.heading:focus h3').waitFor();
  assert.equal(await q('.heading:focus h3').textContent(),'改名');
});
console.log('Pinned outline follows scrolling and edits, locates hidden rows, handles paging and narrow windows OK');
