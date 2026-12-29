import {test} from './browser.mjs';
import assert from 'node:assert/strict';

const source='| 长度 | 单位 |\n| --- | --- |\n| 12 | 毫米 |\n| 15 | 米 |';
await test(async(p,k,f,q)=>{
  // A Web browser on a Mac is still the Web edition.
  await p.evaluate(()=>{window.__rillMac=true});
  await f.fill(source);await k.press('Escape');
  await q('td').first().click();
  assert.equal(await q('.mac-grid').count(),0);
  await p.addInitScript(()=>{window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=async(text=source)=>p.evaluate(text=>rillNative({
    type:'opened',text,documentId:12,name:'测试.md'
  }),text);
  const body=()=>p.evaluate(()=>serialized());
  await open();await q('td').first().click();
  assert.equal(await q('.mac-grid').count(),0);
  await p.addInitScript(()=>{window.__rillMac=true});
  await p.reload();await q('body[data-ready]').waitFor();
  const full='\ufeff上文\r\n\n'+source+'\n\n下文\r\n';
  await open(full);await q('td').nth(1).click();
  const bar=q('.mac-grid .grid-bar');
  const cell=(r,c)=>q('.grid-editor input[data-row="'+r+'"][data-col="'+c+'"]');
  const selection=()=>p.evaluate(()=>{
    const el=document.activeElement;
    return [el.dataset.row,el.dataset.col,el.selectionStart,el.selectionEnd,el.selectionDirection];
  });
  assert.ok(await bar.isVisible());
  assert.ok(await bar.evaluate(b=>b.offsetHeight<=40&&b.scrollWidth<=b.clientWidth));
  assert.ok(await bar.evaluate(b=>b.getBoundingClientRect().bottom<=b.nextElementSibling.getBoundingClientRect().top));
  await cell(1,1).evaluate(el=>el.setSelectionRange(0,1,'backward'));
  const expected=['1','1',0,1,'backward'];
  assert.deepEqual(await selection(),expected);
  for(const side of ['left','right','center']){
    const button=q('.grid-bar [data-align="'+side+'"]');
    await button.click();
    assert.deepEqual(await selection(),expected);
    assert.equal(await button.getAttribute('aria-pressed'),'true');
    assert.equal(await cell(1,1).evaluate(el=>el.style.textAlign),side);
  }
  const aligned=await body();
  await q('.grid-more').click();
  await q('.mac-grid-extra [aria-label="在下方插入行"]').click();
  assert.equal(await q('.grid-scroll tr').count(),4);
  await k.press('Meta+z');
  assert.equal(await body(),aligned);
  await cell(1,1).focus();
  await k.press('Meta+Enter');
  assert.equal(await q('.grid-scroll tr').count(),4);
  await k.press('Meta+z');assert.equal(await body(),aligned);
  await cell(0,0).focus();await k.press('Shift+Tab');
  assert.ok(await q('.grid-size:focus').count());
  await k.press('ArrowRight');assert.ok(await q('[data-align=left]:focus').count());
  await k.press('Escape');assert.ok(await cell(0,0).evaluate(el=>el===document.activeElement));
  await q('.grid-more').click();await k.press('Escape');
  assert.equal((await selection())[0],'0');
  await cell(1,1).evaluate(el=>{el.focus();el.setSelectionRange(0,1,'backward')});
  await q('.grid-remove').click();
  assert.equal(await q('.mac-grid-delete :focus').textContent(),'取消');
  await k.press('Escape');
  assert.deepEqual(await selection(),expected);
  assert.equal(await body(),aligned);
  await q('.grid-remove').click();
  await q('.mac-grid-delete button:last-child').click();
  assert.equal(await body(),'\ufeff上文\r\n\n下文\r\n');
  assert.equal(await bar.count(),0);
  await k.press('Meta+z');assert.equal(await body(),aligned);
  await k.press('Meta+Shift+z');assert.equal(await body(),'\ufeff上文\r\n\n下文\r\n');
  await k.press('Meta+z');
  await q('.block.paragraph').last().click();
  assert.equal(await bar.count(),0);

  await open();await q('td').first().click();
  await cell(1,0).evaluate(el=>{
    el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
    el.value='候选';
    el.dispatchEvent(new InputEvent('input',{isComposing:true,bubbles:true}));
    for(const selector of ['.grid-more','.grid-remove','.grid-size','[data-align=center]','.grid-done']){
      document.querySelector(selector).click();
    }
  });
  assert.equal(await body(),source);
  assert.equal(await q('dialog[open]').count(),0);
  await cell(1,0).evaluate(el=>el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true})));
  assert.equal(await body(),source.replace('12','候选'));
  await k.press('Meta+z');assert.equal(await body(),source);
  await q('.grid-remove').click();await q('.mac-grid-delete button:last-child').click();
  assert.equal(await body(),'');
  await k.press('Meta+z');assert.equal(await body(),source);
  await k.press('Escape');assert.equal(await bar.count(),0);

  // Keep actions above a focused row after scrolling a tall, wide table.
  await open('| A | B | C | D | E |\n|---|---|---|---|---|\n'+'| 1 | 2 | 3 | 4 | 5 |\n'.repeat(50));
  await q('td').first().click();
  await cell(40,4).scrollIntoViewIfNeeded();await cell(40,4).click();
  const visible=()=>bar.evaluate(b=>{
    const rect=b.getBoundingClientRect(),cell=document.activeElement.getBoundingClientRect();
    return rect.top>=0&&rect.left>=0&&rect.right<=innerWidth&&rect.bottom<=cell.top;
  });
  assert.ok(await visible());
  await q('.grid-more').evaluate(button=>{
    button.click();
    const menu=document.querySelector('.mac-grid-extra');
    if(menu.dispatchEvent(new Event('cancel',{cancelable:true})))menu.close();
    button.click();
  });
  await q('.mac-grid-extra [data-align=none]').click();
  await p.setViewportSize({width:1040,height:630});
  await cell(35,3).click();
  assert.ok(await visible());
  await q('.grid-done').click();assert.equal(await bar.count(),0);
},{width:320,height:560});
