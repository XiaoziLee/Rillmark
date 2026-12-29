import {test} from './browser.mjs';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

const variants=[
  ['varlimsup','upper','mover','\u0332'],
  ['varliminf','lower','munder','\u0332'],
  ['varinjlim','direct','munder','→'],
  ['varprojlim','inverse','munder','←']
];
const source=variants.map(([name])=>'序列 $\\'+name+'_{i} X_i$ 的极限\n\n$$\\'+name+'_{i} X_i$$').join('\n\n');
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>{state.inline=true;loadFile({name:'极限.md',text})},source);
  async function verify(target){
    const nodes=target.locator('.rm-varlim');
    const rows=await nodes.evaluateAll(async items=>{
      const box=e=>e.getBoundingClientRect();
      box(items[0]);await document.fonts.ready;
      return items.map(el=>{
        const base=el.querySelector('mi'),mark=el.querySelector('mo');
        const op=el.parentElement.parentElement,script=op.lastElementChild;
        const shape=el.querySelector('mtext');
        const r=box(base),s=box(script),m=box(getComputedStyle(mark).opacity==='0'?shape:mark);
        return {
          name:el.classList[1],side:op.localName,accent:el.firstElementChild.localName,
          letters:base.textContent,direction:mark.textContent,sub:script.textContent,
          x:(s.left+s.right-r.left-r.right)/r.width,
          dy:(m.top+m.bottom-r.top-r.bottom)/2,ratio:m.width/r.width,
          drop:(s.top+s.bottom-r.top-r.bottom)/2
        };
      });
    });
    assert.equal(rows.length,variants.length*2);
    for(const [i,row] of rows.entries()){
      const [,name,mode,symbol]=variants[Math.floor(i/2)];
      const msg=JSON.stringify(row);
      assert.equal(row.name,'rm-'+name);
      assert.equal(row.side,i%2?'munder':'msub');
      assert.equal(row.accent,mode);
      assert.deepEqual([row.letters,row.direction,row.sub],['lim',symbol,'i']);
      assert.ok((mode==='mover'?-row.dy:row.dy)>2,msg);
      assert.ok(i%2? Math.abs(row.x)<.2&&row.drop>4 : row.x>.8&&row.drop>0,msg);
      assert.ok(row.ratio>.8&&row.ratio<1.3,msg);
    }
  }
  await verify(q('#paper'));
  const download=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const copy=await p.context().browser().newPage();
  try{await copy.setContent(await readFile(await (await download).path(),'utf8'));await verify(copy)}
  finally{await copy.close()}
  assert.deepEqual(await p.evaluate(()=>[state.text,dirty]),[source,false]);
  await p.evaluate(()=>{loadFile({name:'命令.md',text:'$$\n\n$$'});draw(3)});
  await k.type('\\varlimsu');
  assert.match(await q('.math-completions [aria-selected=true]').textContent(),/^\\varlimsup/);
  await k.press('Tab');
  assert.equal(await q('.equation-preview .rm-upper').count(),1);
  await k.press('Control+z');
  assert.equal(await f.inputValue(),'$$\n\\varlimsu\n$$');
});
console.log('AMS limit bars, arrow directions, movable scripts, command completion and offline HTML');
