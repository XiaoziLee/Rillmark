import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const version=(await readFile('Cargo.toml','utf8')).match(/^version = "([^"]+)"/m)[1];
await test(async(p,k,f,q)=>{
  const requests=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())});
  const text='练习之外的文稿';
  await f.fill(text);await f.evaluate(n=>n.setSelectionRange(1,4,'backward'));
  const view=q('#guide'),tab=id=>view.locator('[data-page="'+id+'"]').click();
  await k.press('F1');await view.waitFor();
  await tab('formula');
  assert.equal(await view.locator('mfrac').count(),1);
  assert.equal(await view.locator('[data-equation]').textContent(),'(1)');
  const draft=q('#guide-source');await draft.fill('设 $x^3$');
  await view.locator('msup').waitFor();await tab('table');
  assert.equal(await view.locator('tbody tr').count(),3);
  await tab('picture');assert.equal(await view.locator('svg').count(),1);
  await draft.fill('![试图读取](https://invalid.example/sample.png)\n\n<script>alert("x")</script>');
  assert.equal(await view.locator('img[src],script,[href],iframe').count(),0);
  await tab('formula');assert.equal(await draft.inputValue(),'设 $x^3$');
  await view.locator('.guide-sample button').click();await view.locator('mfrac').waitFor();
  if(process.env.RILLMARK_GUIDE_SCREENSHOT)await p.screenshot({path:'target/guide.png'});
  await tab('about');assert.equal(await view.locator('h2').textContent(),'Rillmark '+version);
  await k.press('Escape');await view.waitFor({state:'detached'});
  assert.deepEqual(await f.evaluate(n=>[n===document.activeElement,n.selectionStart,n.selectionEnd,n.selectionDirection,n.value]),
    [true,1,4,'backward',text]);
  assert.deepEqual(await p.evaluate(()=>[state.inline,equationTags,dirty]),[false,'none',true]);
  await q('#view').click();await q('#guide-open').click();await tab('picture');
  assert.doesNotMatch(await draft.inputValue(),/invalid\.example/);
  await view.locator('.guide-top button').click();await view.waitFor({state:'detached'});
  assert.deepEqual(requests,[]);
});
await test(async(p,k,f,q)=>{
  await k.press('Control+,');await q('#guide-open').click();
  for(const tab of await q('#guide nav button').all()){
    await tab.click();
    assert.ok(await q('#guide').evaluate(n=>n.scrollWidth<=n.clientWidth&&n.getBoundingClientRect().right<=innerWidth));
  }
  await k.press('Escape');assert.equal(await q('#view-panel').count(),0);
},{width:360,height:560});
console.log('Local help uses the live renderer, no remote media, version metadata, isolated exercises and selection restore');
