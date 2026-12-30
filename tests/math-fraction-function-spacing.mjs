import {test} from './browser.mjs';
import assert from 'node:assert/strict';

const names='sin cos tan cot sec csc log ln sinh cosh tanh exp arcsin arccos arctan coth'.split(' ');
const first=names.map(name=>'\\'+name+' x');
const terms=[...first,'\\log_2 n','\\sin^2 y','\\cos^2 x','\\ln^2 z'];
const source=Array.from({length:terms.length/2},(_,i)=>
  '$\\frac{'+terms[2*i]+'}{'+terms[2*i+1]+'}$').join('\n\n');

await test(async(p,k,f,q)=>{
  await p.evaluate(text=>{state.inline=true;loadFile({name:'Operators.md',text})},source);
  const rows=await q('#paper .rm-frac-function').evaluateAll(async els=>{
    for(const e of els)e.closest('math').style.fontSize='112px';
    els[0].getBoundingClientRect();await document.fonts.ready;
    return els.map(e=>{
      const name=e.querySelector('mspace + mi');
      const r=name.getBoundingClientRect(),box=name.closest('mpadded').getBoundingClientRect();
      const next=e.lastElementChild.getBoundingClientRect();
      const op=e.querySelector('mo').parentElement.getBoundingClientRect();
      const size=parseFloat(getComputedStyle(name).fontSize);
      return {name:name.textContent,size,operatorHeight:op.height,fill:(r.width-box.width)/size,
        gap:(next.left-r.right)/size,script:e.querySelector('msub,msup')!=null};
    });
  });
  assert.equal(rows.length,terms.length);
  for(const [i,r] of rows.entries()){
    const why=JSON.stringify(r);
    assert.equal(r.name,terms[i].match(/[a-z]+/)[0]);
    assert.ok(Math.abs(r.size-78.4)<.1,why);
    // Test the actual name inside the padded box. A correctly sized
    // fraction can otherwise leave half an em of blank space after arctan.
    assert.ok(Math.abs(r.fill)<.03,why);
    assert.equal(r.operatorHeight,0,why);
    if(!r.script)assert.ok(r.gap>.12&&r.gap<.24,why);
  }
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[source,false]);
});
console.log('All 16 named operators fill the intended fraction width without consuming the gap before the variable');
