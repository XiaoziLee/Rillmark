import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(page,key,field,q)=>{
  const load=async()=>page.evaluate(()=>{loadFile({name:'ams.md',text:'$$\n\n$$'});draw(3)});
  const selected=q('.math-completions [aria-selected=true]');
  const unsupported=await page.evaluate(()=>{
    const bad=[];
    for(const [name,[,snippet]] of texCommands([],false,true)){
      if(!snippet.startsWith('\\begin{'))continue;
      const text='$$\n'+snippet.replace(/[«»]/g,'')+'\n$$';
      if(!call({op:'render',text,inline:true,tags:'ams'})[0]?.html.includes('<math'))bad.push(name);
    }
    return bad;
  });
  assert.deepEqual(unsupported,[]);
  await load();
  await key.type('\\begin{');
  assert.equal(await q('.math-completions .math-option').count(),8);
  await key.type('align');
  assert.match(await selected.textContent(),/^\\begin\{align\}/);
  await key.type('at');
  assert.match(await selected.textContent(),/^\\begin\{alignat\}/);
  await key.press('Tab');
  assert.equal(await q('.equation-preview .rm-alignat mtr').count(),2);
  for(const token of ['x','a','y','b','u','c','v','d']){
    assert.equal(await field.evaluate(f=>f.value.slice(f.selectionStart,f.selectionEnd)),token);
    await key.press('Tab');
  }
  await key.press('Control+z');
  assert.equal(await field.inputValue(),'$$\n\\begin{alignat\n$$');
  await key.press('Escape');
  await q('#equation-tags').selectOption('ams');
  for(const name of ['align','align*','alignat*','equation*','gather*','multline*']){
    await load();
    await key.type('\\begin{'+name);
    assert.ok((await selected.textContent()).startsWith('\\begin{'+name+'}'));
    await key.press('Enter');
    const text=await field.inputValue();
    assert.ok(text.includes('\\begin{'+name+'}')&&text.includes('\\end{'+name+'}'),text);
    assert.equal(await q('.equation-preview math').count(),1);
    assert.equal(await q('.equation-preview mtd:last-child mtext').count(),name.endsWith('*')?0:2);
  }
  await q('#inline').click();
  await page.evaluate(()=>{loadFile({name:'inline.md',text:'公式 $x$'});draw(5)});
  await key.type('+\\begin{align');
  const candidates=await q('.math-completions .math-option').allTextContents();
  assert.ok(candidates.some(label=>label.startsWith('\\begin{alignedat}')));
  assert.ok(candidates.every(label=>!label.startsWith('\\begin{align}')&&!label.includes('alignat*')));
  await key.type('edat');await key.press('Tab');
  assert.equal(await q('.inline-preview .rm-alignat mtr').count(),2);
});
console.log('AMS begin suggestions, exact name priority, starred numbering and inline filtering OK');
