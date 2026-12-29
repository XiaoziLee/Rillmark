import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const def='$$\\providecommand{\\slotpair}[2][x]{(#1,#2)}$$';
const ignored='$$\\providecommand{\\slotpair}[2][y]{#1+#2}$$';
const built='$$\\providecommand{\\sqrt}[1][y]{#1}$$';
const line='默认 $\\slotpair{a}$，显式 $\\slotpair[z]{b}$，原有 $\\sqrt[3]{c}$。';
const doc=[def,ignored,built,line].join('\r\n\r\n');
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>{state.inline=true;loadFile({name:'宏回退.md',text})},doc);
  const content=q('#paper p math');
  assert.deepEqual((await content.allTextContents()).slice(0,2),['(x,a)','(z,b)']);
  assert.equal(await content.locator('mroot').count(),1);
  assert.equal(await q('#paper .math-error').count(),0);
  await q('#paper .math').first().click();
  assert.equal(await f.inputValue(),def);
  await f.evaluate(el=>{const i=el.value.indexOf('[x]')+1;el.setSelectionRange(i,i+1)});
  await k.insertText('v');await k.press('Escape');
  assert.equal(await content.first().textContent(),'(v,a)');
  await k.press('Control+z');await p.waitForFunction(()=>state.text.includes('[2][x]'));await k.press('Escape');
  assert.equal(await p.evaluate(()=>serialized()),doc);
  const check=await p.evaluate(({def,ignored,built,line})=>{
    const [index]=call({op:'mathRuns',inline:true,math:{runs:[[def,ignored,built].join('\n\n')],scan:true}});
    const before=index.map(([,tex,block])=>[tex,block]);
    const html=before=>call({op:'mathRuns',inline:true,math:{runs:[line],before}})[0][0].html;
    return [html(before),html(before.slice(1)),html([])];
  },{def,ignored,built,line});
  assert.match(check[0],/<mi>x<\/mi>/);assert.match(check[1],/<mi>y<\/mi>/);
  assert.doesNotMatch(check[2],/<mi>[xyz]<\/mi>/);
  for(const id of ['export-html','export-plain']){
    const saved=p.waitForEvent('download');
    await q('#export').click();await q('#'+id).click();
    const html=await readFile(await (await saved).path(),'utf8');
    assert.doesNotMatch(html,/rmOptional|math-error">/);
    assert.ok(html.includes('<mi>x</mi>')&&html.includes('<mi>z</mi>')&&html.includes('<mroot>'));
  }
  await p.evaluate(()=>{loadFile({name:'模板.md',text:'$$\n\n$$'});draw(3)});
  await k.type('\\providecomm');await k.press('Tab');
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'pair');
  await k.press('Control+z');assert.equal(await f.inputValue(),'$$\n\\providecomm\n$$');
});
console.log('Optional providecommand honors prior macros and built-ins across edits, indexed runs, undo and exports');
