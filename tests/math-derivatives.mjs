import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// 10pt article + amsmath, amssymb, physics, TeX Live 2026. Both spellings
// produce identical \wd0, \ht0 and \dp0 in a \displaystyle hbox.
const pairs=[
  ["\\dv[2]{y}{x}","\\frac{\\mathrm{d}^2 y}{\\mathrm{d} x^2}",18.15697,14.9051,6.85951],
  ["\\pdv[2]{f}{x}","\\frac{\\partial^2 f}{\\partial x^2}",18.72296,14.9051,6.85951],
  ["\\pdv{f}{x}{y}","\\frac{\\partial^2 f}{\\partial x \\partial y}",25.10602,14.9051,8.80396],
  ["\\pdv[n+1]{u}{t}","\\frac{\\partial^{n+1} u}{\\partial t^{n+1}}",29.55753,14.9051,6.85951],
  ["\\dv[2]{t}","\\frac{\\mathrm{d}^2}{\\mathrm{d}t^2}",16.05281,14.9051,6.85951],
  ["\\dd[2]{x}","\\mathrm{d}^2 x",15.75697,8.64003,0]
];
const display=pairs.flatMap(([name,tex])=>[name,tex].map(s=>'$$'+s+'$$')).join('\n\n');
const md=display+'\r\n\r\n行内 $\\pdv[2]{f}{x}$。\n\n$$\\pdv[2]$$';
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>{state.inline=true;loadFile({name:'高阶导数.md',text})},md);
  assert.equal(await q('#paper math').count(),pairs.length);
  await q('#view').click();await q('#syntax-physics').click();await k.press('Escape');
  async function verify(root){
    const results=await root.locator('math[display=block]').evaluateAll(async ms=>{
      ms[0].getBoundingClientRect();await document.fonts.ready;
      return ms.map(m=>{
        const rect=m.getBoundingClientRect();
        return {text:m.textContent,markup:m.innerHTML,width:rect.width,height:rect.height};
      });
    });
    assert.equal(results.length,pairs.length*2);
    for(let i=0;i<pairs.length;i++){
      const [expr]=pairs[i],first=results[i*2],second=results[i*2+1];
      assert.ok(first.width>0&&first.height>0&&!/[\[\]]/.test(first.text),expr);
      assert.equal(first.markup,second.markup,expr);
      assert.ok(Math.abs(first.width-second.width)<.05&&Math.abs(first.height-second.height)<.05,expr);
    }
    assert.equal(await root.locator('p math msup').count(),2);
    assert.equal(await root.locator('p math mfrac').count(),1);
    assert.equal(await root.locator('.math-error').last().textContent(),'$$\\pdv[2]$$');
  }
  await verify(q('#paper'));
  const save=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const reader=await p.context().browser().newPage();
  try{
    await reader.setContent(await readFile(await (await save).path(),'utf8'));
    await verify(reader.locator('article'));
  }finally{await reader.close()}
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[md,false]);
  await q('#paper .math').first().click();
  assert.ok((await f.inputValue()).includes('\\dv[2]{y}{x}'));
  assert.equal(await q('.equation-preview msup').count(),2);
  await k.press('Escape');await q('#view').click();await q('#syntax-physics').click();await k.press('Escape');
  assert.equal(await q('#paper math').count(),pairs.length);
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[md,false]);
  await q('#view').click();await q('#syntax-physics').click();await k.press('Escape');
  const cross=await p.evaluate(()=>{
    const runs=['见 $\\eqref{derivative}$','$$\\pdv[2]{u}{x}\\label{derivative}$$'];
    const [,tail]=call({op:'mathRuns',inline:true,math:{runs,scan:true}});
    const after=tail.map(([offset,tex,display])=>[tex,display]);
    const groups=call({op:'mathRuns',inline:true,tags:'all',math:{runs:[runs[0]],after}});
    return groups[0][0].html;
  });
  assert.ok(cross.includes('data-equation="#rm-eq-derivative">(1)</a>'),cross);
  for(const [prefix,command,first] of [['partialder','partialderivative','2'],['pder','pderivative','f']]){
    await p.evaluate(()=>{loadFile({name:'命令.md',text:'$$\n\n$$'});draw(3)});
    await k.type('\\'+prefix);
    assert.ok((await q('.math-completions [aria-selected=true]').textContent()).startsWith('\\'+command));
    await k.press('Tab');
    assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),first);
    await k.press('Control+z');assert.equal(await f.inputValue(),'$$\n\\'+prefix+'\n$$');
  }
});
console.log('Opt-in derivatives keep mixed partials, explicit orders and unsupported input distinct in editing and offline HTML');
