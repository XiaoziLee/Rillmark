import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(page,key,field,q)=>{
  const load=async()=>page.evaluate(()=>{loadFile({name:'symbols.md',text:'$$\n\n$$'});draw(3)});
  const command=q('.math-completions [aria-selected=true]');
  const selection=()=>field.evaluate(f=>f.value.slice(f.selectionStart,f.selectionEnd));
  await load();
  await key.type('\\begin{vm');
  assert.match(await command.textContent(),/^\\begin\{vmatrix\}/);
  await key.press('Tab');
  assert.equal(await q('.equation-preview mtd').count(),4);
  for(const name of ['a','b','c','d']){
    assert.equal(await selection(),name);
    await key.press('Tab');
  }
  assert.equal(await field.inputValue(),'$$\n\\begin{vmatrix}\na & b \\\\\nc & d\n\\end{vmatrix}\n$$');
  await key.press('Control+z');
  assert.equal(await field.inputValue(),'$$\n\\begin{vm\n$$');
  for(const [prefix,name,selector] of [
    ['undera','under',''], // No command, leave the user's text alone.
    ['underbr','underbrace','munder munder'],['boxe','boxed','mi'],
    ['mathfr','mathfrak','mi'],['ce','ce','msub'],['iint','iint','mo']
  ]){
    await load();
    await key.type('\\'+prefix);
    if(!selector||prefix==='iint')assert.equal(await command.count(),0);
    else{
      assert.ok((await command.textContent()).startsWith('\\'+name));
      await key.press('Tab');
    }
    if(selector)assert.ok(await q('.equation-preview '+selector).count());
  }
  for(const enabled of [false,true,false]){
    await load();
    await key.type('\\pdv');
    assert.equal(await command.count(),Number(enabled));
    if(enabled){
      await key.press('Tab');
      assert.equal(await selection(),'u');
      await key.press('Tab');
      assert.equal(await selection(),'x');
      assert.equal(await q('.equation-preview mfrac').count(),1);
      const unsupported=await page.evaluate(()=>Array.from(texCommands([],true)).flatMap(([name,[,pattern]])=>{
        const text='$$\nx'+pattern.replace(/[«»]/g,'')+'\n$$';
        return call({op:'render',text})[0]?.html.includes('<math')?[]:[name];
      }));
      assert.deepEqual(unsupported,[]);
    }
    await key.press('Escape');
    await q('#view').click();await q('#syntax-physics').click();await key.press('Escape');
  }
});
console.log('Additional TeX symbols, determinant stops, chemistry and opt-in physics completions OK');
