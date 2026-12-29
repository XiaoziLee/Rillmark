import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  const line='let item = "🌏token";\r\n';
  const source='~~~~rust\r\n'+line.repeat(94000)+'~~~~\r\n';
  await p.evaluate(async text=>{
    // Keep the real system clipboard untouched.
    document.execCommand=action=>{
      if(action!=='copy')return false;
      const clipboardData=new DataTransfer();
      const e=new ClipboardEvent('copy',{clipboardData,cancelable:true,bubbles:true});
      document.dispatchEvent(e);
      // Gecko creates its own DataTransfer for synthetic copy events.
      window.clip=e.clipboardData.getData('text/plain');
      return e.defaultPrevented;
    };
    await webOpen(new File([text],'片段.md'));
  },source);
  const first=q('#paper .code-fragment').first();
  const view=await first.locator('pre code').textContent();
  assert.ok(view.length<=4096&&view.startsWith('let item')&&view.endsWith('\n'));
  assert.equal(await q('#paper .fence-tools').count(),0);
  const point=await first.locator('.syntax-string').nth(1).evaluate(el=>{
    const range=document.createRange();
    range.setStart(el.firstChild,3);range.setEnd(el.firstChild,4);
    const box=range.getBoundingClientRect();
    return {x:box.left+1,y:box.top+box.height/2};
  });
  await p.mouse.click(point.x,point.y);
  const at='~~~~rust\n'.length+line.replace('\r','').length+line.indexOf('token');
  assert.equal(await f.evaluate(el=>el.selectionStart),at);
  assert.ok(await p.evaluate(()=>active.block.kind==='code'));
  await k.insertText('改');
  assert.ok(await p.evaluate(()=>pageEdits.get(0).text.startsWith('~~~~rust\r\nlet item = "🌏token";\r\nlet item = "🌏改token";\r\n')));
  const bar=q('.editing .fragment-tools');
  await bar.getByText('复制此段').click();
  const expected=view.slice(0,-1).replace('token";\nlet item = "🌏','token";\nlet item = "🌏改');
  assert.equal(await p.evaluate(()=>clip),expected);
  await bar.getByText('选择此段').click();
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),expected);
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&pageEdits.size===0);
  await k.press('Escape');
  await p.evaluate(()=>flow.jump({page:19,offset:3145},undefined,false));
  await q('#paper .code-fragment pre code.language-rust').first().waitFor();
  const hit=await p.evaluate(async()=>{
    const b=blocks.find(b=>b.literal&&b.node.getBoundingClientRect().bottom>200);
    const start=state.text.indexOf('🌏token',b.start);
    const range=streamLiteral.range(b,start,start+'🌏token'.length);
    range.startContainer.parentElement.scrollIntoView({block:'center'});
    const box=range.getBoundingClientRect();
    // Mounting the preceding fragment replaces a height estimate. A line
    // already on screen must not jump away while the user is about to click.
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    return {x:box.left+1,y:box.top+box.height/2,expected:flow.store.point(start),
      text:range.toString(),shift:range.getBoundingClientRect().top-box.top};
  });
  assert.equal(hit.text,'🌏token');
  assert.ok(Math.abs(hit.shift)<2,'code moved '+hit.shift+'px while settling');
  await p.mouse.click(hit.x,hit.y);
  assert.deepEqual(await p.evaluate(()=>flow.cursor()),hit.expected);
  await k.press('Enter');
  assert.ok(await f.evaluate(el=>el.value.slice(el.selectionStart-1,el.selectionStart+2)==='\n🌏'));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&pageEdits.size===0);
});
console.log('literal syntax spans map to exact code offsets across windows, local actions preserve delimiters and undo');
