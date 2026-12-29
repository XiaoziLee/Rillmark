import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  const original='|项|图|值|\n|:---|:---:|---:|\n|甲|🌍|1|\n|乙|月|2|\n|丙|星|3|';
  await f.fill(original);await k.press('Escape');await q('td').first().click();
  const row=n=>q('.grid-editor tr').nth(n).locator('input').evaluateAll(es=>es.map(e=>e.value));
  async function drag(selector,from,to,cancel=false){
    const center=async el=>{const b=await el.boundingBox();return [b.x+b.width/2,b.y+b.height/2]};
    const handles=q(selector);
    await p.mouse.move(...await center(handles.nth(from)));await p.mouse.down();
    await p.mouse.move(...await center(handles.nth(to)),{steps:6});
    assert.equal(await q('.grid-drop').count(),1);
    if(cancel)await k.press('Escape');
    await p.mouse.up();
    assert.equal(await q('.grid-drop').count(),0);
  }
  await drag('.grid-row',0,2,true);
  assert.deepEqual(await row(1),['甲','🌍','1']);
  assert.equal(await p.evaluate(()=>state.text),original);
  await drag('.grid-column',0,2);
  assert.deepEqual(await row(0),['值','图','项']);
  assert.deepEqual(await row(2),['2','月','乙']);
  assert.deepEqual(await q('.grid-editor th input').evaluateAll(es=>es.map(e=>e.style.textAlign)),['right','center','left']);
  await drag('.grid-row',0,2);
  assert.deepEqual(await row(1),['3','星','丙']);
  assert.deepEqual(await row(3),['1','🌍','甲']);
  await k.press('Control+z');assert.deepEqual(await row(1),['1','🌍','甲']);
  await k.press('Control+z');assert.equal(await p.evaluate(()=>state.text),original);
})
