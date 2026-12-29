import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const def='\\newcommand{\\pair}[2][x]{(#1,#2)}';
const intro='$$'+def+'$$';
const line='默认 $\\pair{a}$，指定 $\\pair[\\sqrt{b}]{c}$。';
const md=intro+'\r\n\r\n'+line+'\n\n`\\pair[q]{a}`\n\n$\\pair[2{y}$';
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>{state.inline=true;loadFile({name:'缺省参数.md',text})},md);
  const expressions=q('#paper p math');
  assert.deepEqual(await expressions.allTextContents(),['(x,a)','(b,c)']);
  assert.equal(await expressions.nth(1).locator('msqrt').count(),1);
  assert.equal(await q('#paper p code').textContent(),'\\pair[q]{a}');
  assert.equal(await q('#paper p').last().textContent(),'$\\pair[2{y}$');
  await q('#paper .math').first().click();
  assert.ok((await f.inputValue()).includes(def));
  await f.evaluate(field=>{const i=field.value.indexOf('[x]')+1;field.setSelectionRange(i,i+1)});
  await k.insertText('z');await k.press('Escape');
  assert.deepEqual(await expressions.allTextContents(),['(z,a)','(b,c)']);
  await k.press('Control+z');
  await p.waitForFunction(()=>state.text.includes('[2][x]'));
  await k.press('Escape');
  assert.deepEqual(await expressions.allTextContents(),['(x,a)','(b,c)']);
  assert.equal(await p.evaluate(()=>serialized()),md);
  const window=await p.evaluate(({def,line})=>{
    const [scan]=call({op:'mathRuns',inline:true,math:{runs:['$$'+def+'$$'],scan:true}});
    const before=scan.map(([offset,tex,mode])=>[tex,mode]);
    const grab=before=>call({op:'mathRuns',inline:true,math:{runs:[line],before}})[0][0].html;
    const first=grab(before),empty=grab([]);
    before[0][0]=before[0][0].replace('[x]','[z]');
    return [first,empty,grab(before)];
  },{def,line});
  assert.ok(window[0].includes('<mi>x</mi>')&&window[0].includes('<msqrt>'));
  assert.ok(!window[1].includes('<math'));
  assert.ok(window[2].includes('<mi>z</mi>')&&window[2].includes('<msqrt>'));
  const copy=await p.context().browser().newPage();
  try{
    for(const mode of ['#export-html','#export-plain']){
      const saved=p.waitForEvent('download');
      await q('#export').click();await q(mode).click();
      const html=await readFile(await (await saved).path(),'utf8');
      assert.doesNotMatch(html,/rmOptional/);
      await copy.setContent(html);
      assert.deepEqual(await copy.locator('article p math').allTextContents(),['(x,a)','(b,c)']);
    }
  }finally{await copy.close()}
  await p.evaluate(()=>{loadFile({name:'模板.md',text:'$$\n\n$$'});draw(3)});
  await k.type('\\newcomm');await k.press('Tab');
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'pair');
  await k.press('Tab');
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'x');
  await k.press('Control+z');
  assert.equal(await f.inputValue(),'$$\n\\newcomm\n$$');
});
console.log('Optional macro arguments preserve typed source, repeated calls, cross-window edits, completion, undo and export');
