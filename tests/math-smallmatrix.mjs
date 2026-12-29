import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const fences=[['p','()'],['b','[]'],['B','{}'],['v','||'],['V','‖‖'],['','']];
const matrix=(kind,align='')=>{
  const name=kind+'smallmatrix'+(align?'*':'');
  return '\\begin{'+name+'}'+(align?'['+align+']':'')+'1&22\\\\333&4\\end{'+name+'}';
};
const first='$$\n'+matrix('p','r')+'\n$$';
const prose=fences.map(([kind])=>'句中 $'+matrix(kind)+'$ 小矩阵。').join('\n\n');
const doc=[first,prose,'$$'+matrix('b','l')+'$$','$$\\begin{matrix}1&22\\\\333&4\\end{matrix}$$'].join('\n\n');
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>{state.inline=true;loadFile({name:'紧凑矩阵.md',text})},doc);
  const compact=q('#paper mtable[scriptlevel="1"]'),inline=q('#paper p math');
  assert.equal(await compact.count(),8);assert.equal(await inline.count(),6);
  for(const [i,[,fence]] of fences.entries()){
    const m=inline.nth(i);
    assert.equal((await m.locator('mo').allTextContents()).join(''),fence);
    assert.deepEqual(await m.locator('mtd').allTextContents(),['1','22','333','4']);
  }
  await p.evaluate(()=>document.fonts.ready);
  const compare=await q('#paper math[display=block] mtable').evaluateAll(tables=>tables.map(t=>{
    const cells=[...t.querySelectorAll('mn')].map(e=>e.getBoundingClientRect());
    return {w:t.getBoundingClientRect().width,h:t.getBoundingClientRect().height,
      right:cells[0].right-cells[2].right,left:cells[0].x-cells[2].x};
  }));
  const [right,left,normal]=compare,why=JSON.stringify(compare);
  assert.ok(Math.abs(right.right)<1&&Math.abs(right.left)>4,why);
  assert.ok(Math.abs(left.left)<1&&Math.abs(left.right)>4,why);
  assert.ok(right.w<normal.w&&right.h<normal.h,why);
  if(process.env.RILLMARK_MATH_METRICS){
    const boxes=await inline.evaluateAll(async math=>{
      for(const m of math)m.style.cssText='display:inline;display:inline math;font-size:32px;padding:0;overflow:visible';
      math[0].getBoundingClientRect();await document.fonts.ready;
      return math.map(m=>{
        const box=m.getBoundingClientRect(),table=m.querySelector('mtable').getBoundingClientRect();
        return [box.width,box.height,table.width,table.height].map(v=>+(v*10/32).toFixed(3));
      });
    });
    console.log(JSON.stringify(boxes));
  }
  await compact.first().locator('mn').first().click();
  assert.equal(await f.inputValue(),first);
  await f.fill(first.replace('22','\\bad'));
  await q('.tex-issue').click();
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'\\bad');
  await k.insertText('22');await k.press('Escape');
  assert.equal(await p.evaluate(()=>serialized()),doc);
  for(const id of ['export-html','export-plain']){
    const saved=p.waitForEvent('download');
    await q('#export').click();await q('#'+id).click();
    const html=await readFile(await (await saved).path(),'utf8');
    assert.equal((html.match(/<mtable [^>]*scriptlevel="1"/g)||[]).length,8);
    assert.ok(html.includes('data-columns="left"')&&html.includes('data-columns="right"'));
  }
  await p.evaluate(()=>{loadFile({name:'模板.md',text:'$$\n\n$$'});draw(3)});
  await k.type('\\psmallm');await k.press('Tab');
  assert.ok((await f.inputValue()).includes('\\begin{psmallmatrix}'));
  assert.equal(await q('.equation-preview mtable[scriptlevel="1"]').count(),1);
  await k.press('Control+z');assert.equal(await f.inputValue(),'$$\n\\psmallm\n$$');
});
console.log('Mathtools compact grids preserve script size, five delimiter pairs, column alignment, edits and HTML');
