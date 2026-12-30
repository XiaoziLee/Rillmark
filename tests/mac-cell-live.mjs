import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCells} from './helpers/mac-cells.mjs';
import {startPreedit} from './helpers/preedit.mjs';

await test(async(p,k,f,q)=>{
  const {cell,select,expect,open,menu}=await macCells(p,k,q);
  const view=q('.mac-cell-sheet');
  const initial='**Morning** air *drifts* at $x^2$ by **Morning**.';
  const doc='A weather notebook\n\n| Time | Forecast |\n| --- | --- |\n| 06:00 | '+initial+
    ' |\n| 07:00 | A second row gives the table some width to work with. |\n\nAfter the clouds.\n\n';
  await p.evaluate(text=>{
    state.inline=true;
    loadFile({name:'Sky.md',text});
    const a=state.text.indexOf('| 06:00');
    draw(a+2,a+2,{row:1,col:1});
  },doc);
  const hit=async n=>view.locator('strong').nth(1).evaluate((el,n)=>{
    const r=new Range();
    r.setStart(el.firstChild,n);r.setEnd(el.firstChild,n+1);
    const b=r.getBoundingClientRect();
    return [b.left+1,b.top+b.height*.5];
  },n);
  const end=async()=>{
    await select(initial.length);
    await p.waitForFunction(()=>!document.querySelector('.mac-cell-sheet .inline-mark'));
  };
  assert.equal(await view.locator('msup').count(),1);
  assert.equal(await view.locator('em').textContent(),'drifts');
  assert.equal(await cell.evaluate(el=>getComputedStyle(el).opacity),'0');
  const start=initial.lastIndexOf('Morning');
  await p.mouse.click(...await hit(3));await expect(initial,start+3);
  assert.equal(await view.locator('.inline-mark').count(),2);
  await k.insertText('🌙');
  assert.equal(await p.evaluate(()=>serialized()),doc.replace('by **Mor','by **Mor🌙'));
  await menu('undo');await expect(initial,start+3);
  for(const [from,to] of [[1,6],[6,1]]){
    await end();
    const a=await hit(from),b=await hit(to);
    await p.mouse.move(...a);await p.mouse.down();
    await p.mouse.move(...b,{steps:9});await p.mouse.up();
    await expect(initial,start+1,start+6,from>to?'backward':'forward');
    assert.equal(await view.locator('.mac-text-selection').textContent(),'ornin');
  }
  await end();await p.mouse.dblclick(...await hit(3));
  await expect(initial,start,start+7);
  await end();
  const b=await view.locator('math').boundingBox();
  await p.mouse.click(b.x+b.width/2,b.y+b.height/2);
  await expect(initial,initial.indexOf('x^2'),initial.indexOf('2$')+1);
  await k.press('ArrowRight');
  await expect(initial,initial.indexOf('2$')+1);
  await k.press('Backspace');await k.insertText('3');await k.press('ArrowRight');
  assert.equal(await view.locator('msup').textContent(),'x3');
  assert.equal(await p.evaluate(()=>serialized()),doc.replace('x^2','x^3'));

  for(const mode of ['short','fragment','paged']){
    const source='**晨**<Br />🌙\\|*夜*',check=await open(mode,source);
    assert.equal(await view.textContent(),'晨\n🌙|夜');
    await select(3);
    const ime=await startPreedit(p);
    await ime.compose('guang');
    assert.equal(await view.count(),0);await check(source);
    await ime.commit('光');
    await check(source.replace('晨','晨光'));
    assert.equal(await view.locator('strong').textContent(),'晨光');
    await k.press('Meta+z');await check(source);
    await k.press('Shift+Tab');assert.equal(await view.count(),0);
    await k.press('Tab');assert.equal(await view.count(),1);
  }
  const check=await open('short','Sky.');
  assert.equal(await view.count(),0);
  await k.type(' **clear**');
  assert.equal(await view.locator('strong').textContent(),'clear');
  await check('Sky. **clear**');
  await k.press('Backspace');assert.equal(await view.locator('strong').count(),0);
  await check('Sky. **clear*');
});
console.log('Mac cell reading, mouse positions, undo, formulas and IME text agree with the editable Markdown');
