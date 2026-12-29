import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(page,key,field,q)=>{
  const load=async (text='$$\n\n$$',pos=3)=>{
    await page.evaluate(({text,pos})=>{loadFile({name:'commands.md',text});draw(pos)},{text,pos});
  };
  const selected=()=>field.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd));
  const chosen=()=>q('.math-completions .math-option[aria-selected=true]').textContent();
  const closed=async()=>assert.equal(await q('.math-completions').count(),0);
  // Ensure every built-in symbol and command snippet is accepted by the
  // bundled math-core parser. The twelve templates have their own suite.
  const unsupported=await page.evaluate(()=>Array.from(texCommands([])).flatMap(([name,[,pattern]])=>{
    const text='$$\nx'+pattern.replace(/[«»]/g,'')+'\n$$';
    const [block]=call({op:'render',text});
    return !block?.html.includes('<math')?[name]:[];
  }));
  assert.deepEqual(unsupported,[]);
  await load();
  await key.type('\\fr');
  assert.match(await chosen(),/^\\frac/);
  await key.press('Tab');
  assert.equal(await field.inputValue(),'$$\n\\frac{a}{b}\n$$');
  assert.equal(await selected(),'a');
  await key.press('Control+z');
  assert.equal(await field.inputValue(),'$$\n\\fr\n$$');
  assert.equal(await field.evaluate(el=>el.selectionStart),6);
  await closed();
  // Nested snippets must keep the remaining outer tab stops.
  await load();
  await key.type('\\fr');
  await key.press('Enter');
  await key.type('\\sq');
  await key.press('Tab');
  assert.equal(await selected(),'x');
  await key.type('1+y');
  await key.press('Tab');
  assert.equal(await selected(),'b');
  await key.type('\\alp');
  await q('.math-completions .math-option').click();
  await key.press('Tab');
  assert.equal(await field.inputValue(),'$$\n\\frac{\\sqrt{1+y}}{\\alpha}\n$$');
  assert.equal(await q('.equation-preview mfrac msqrt').count(),1);
  assert.equal(await field.evaluate(el=>el.selectionStart),fieldEnd(await field.inputValue()));
  await load();
  await key.type('x = \\a');
  assert.match(await chosen(),/^\\alpha/);
  assert.match(await q('.math-sample').textContent(),/α/);
  await key.press('ArrowDown');
  assert.doesNotMatch(await chosen(),/^\\alpha/);
  if(process.env.RILLMARK_MATH_SHOTS)await page.screenshot({path:'test-results/math-completion.png'});
  await key.press('ArrowUp');
  await key.press('Escape');
  await closed();
  assert.equal(await q('.math-sample').count(),0);
  assert.equal(await field.inputValue(),'$$\nx = \\a\n$$');
  await key.type('lpha');
  await closed();
  await key.press('Enter');
  assert.equal(await field.inputValue(),'$$\nx = \\alpha\n\n$$');
  // A matrix row break, TeX comment, or ordinary Markdown is not a command.
  for(const input of ['\\\\fr','% \\fr','\\unknown']){
    await load();
    await key.type(input);
    await closed();
  }
  await load('正文',2);
  await key.type('\\fr');
  await closed();
  await load('$$\n{1}{2}\n$$');
  await key.type('\\fr');
  await key.press('Tab');
  assert.equal(await field.inputValue(),'$$\n\\frac{1}{2}\n$$');
  await load('$$\n\\begin{}\n$$',10);
  await key.type('pm');
  await key.press('Enter');
  assert.equal(await selected(),'a');
  assert.equal(await q('.equation-preview mtr').count(),2);
  await page.setViewportSize({width:320,height:580});
  await load();
  await key.type('x'.repeat(36)+'+\\s');
  const box=await q('.math-completions').boundingBox();
  assert.ok(box.x>=0&&box.x+box.width<=320&&box.y>=0&&box.y+box.height<=580,JSON.stringify(box));
  await key.press('ArrowLeft');
  await closed();
  await key.press('ArrowRight');
  await key.type('q');
  await key.press('Control+Enter');
  await closed();
  assert.equal(await page.evaluate(()=>state.text),'$$\n'+'x'.repeat(36)+'+\\sq\n$$\n\n');
});
function fieldEnd(value){return value.indexOf('\n$$')}
console.log('Offline TeX completions, keyboard and pointer, nesting, command boundaries and undo OK');
