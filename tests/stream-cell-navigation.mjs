import {startPreedit} from './helpers/preedit.mjs';
import assert from 'node:assert/strict';
import {test} from './browser.mjs';

function fixture(){
  const fixed=text=>text.padEnd(63,' ')+'\n';
  const header=fixed('| ID | Value | Tail |')+fixed('| --- | --- | --- |');
  const body=Array.from({length:35000},(_,i)=>fixed('| r'+i+' | v'+i+' | t'+i+' |')).join('');
  return header+body+'\nOutside.\n\n'+header+body;
}
const source=fixture();

await test(async(p,k,f,q)=>{
  await p.evaluate(text=>webOpen(new File([text],'wide.md')),source);
  const cell=q('.table-fragment input:focus');
  const focus=(row,col)=>p.evaluate(async({row,col})=>{
    const offset=(row+2)*64,page=Math.floor(offset/PAGE);
    await flow.jump({page,offset:offset%PAGE},undefined,false);
    const deadline=performance.now()+2500;
    while(paper.hasAttribute('data-context-pending')&&performance.now()<deadline)
      await new Promise(resolve=>requestAnimationFrame(resolve));
    const at=flow.store.local({page,offset:offset%PAGE});
    draw(at+2,at+2,{fragmentRow:at,col,still:true});
  },{row,col});
  async function expect(key,text){
    await k.press(key);
    await p.waitForFunction(text=>document.activeElement?.value===text,text);
    assert.equal(await cell.inputValue(),text);
    assert.ok(await cell.evaluate(el=>{
      const view=scrollPane.getBoundingClientRect(),box=el.getBoundingClientRect();
      return box.top>=view.top-1&&box.bottom<=view.bottom+1;
    }),text+' out of the viewport');
  }
  await focus(61,2);
  assert.equal(await cell.inputValue(),'t61');
  await expect('Tab','r62');
  await expect('Shift+Tab','t61');
  await expect('Enter','t62');
  await expect('Shift+Enter','t61');
  await expect('Shift+Tab','v61');
  await expect('Enter','v62');
  await focus(1021,2);
  await expect('Tab','r1022');
  await expect('Shift+Enter','r1021');
  await expect('Enter','r1022');
  await expect('Shift+Tab','t1021');
  await focus(0,1);
  await expect('Shift+Enter','Value');
  await expect('Enter','v0');
  await focus(34999,2);
  await expect('Tab','');
  assert.equal(await cell.getAttribute('data-col'),'0');
  assert.ok(await p.evaluate(()=>dirty&&state.text.includes('|  |  |  |\n\nOutside.')));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size&&!flow.reading);
  assert.ok(await p.evaluate(()=>!state.text.includes('|  |  |  |')));
  assert.ok(await p.evaluate(()=>!dirty&&!pageEdits.size&&flow.store.pieces.length<=3));
});

await test(async(p,k,f,q)=>{
  await p.evaluate(async text=>{
    await webOpen(new File([text],'edge.md'));
    const at=PAGE-64;
    draw(at+2,at+2,{fragmentRow:at,col:2,still:true});
    const fetch=flow.store.fetch;
    const wait=new Promise(resolve=>window.release=resolve);
    flow.store.fetch=async(...args)=>{
      window.asked=true;
      await wait;return fetch(...args);
    };
  },source);
  const cell=q('.table-fragment input:focus');
  assert.equal(await cell.inputValue(),'t1021');
  await k.press('Tab');
  await p.waitForFunction(()=>window.asked);
  const {compose,commit}=await startPreedit(p);
  await compose('zhong');
  await p.evaluate(()=>release());
  await p.waitForTimeout(70);
  assert.ok(await p.evaluate(()=>composing&&!dirty&&active.fragmentCell.input===document.activeElement));
  await commit('中');
  assert.equal(await cell.inputValue(),'t1021中');
  await k.press('Tab');
  await p.waitForFunction(()=>document.activeElement?.value==='r1022');
  await k.press('Shift+Tab');
  await p.waitForFunction(()=>document.activeElement?.value==='t1021中');
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size);
});
console.log('long-table forward/reverse keys cross physical and display edges, skip repeated headings and protect late IME');
