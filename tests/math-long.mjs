import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.evaluate(()=>{
    for(const [opener,closer] of [['$$','$$'],['\\[','\\]'],['~~~math','~~~']]){
      for(const size of [4096,4097,16384,16385]){
        const body=opener+'\n\\frac{a}{b}';
        const text=body.padEnd(size-closer.length-1)+'\n'+closer;
        const ranges=call({op:'streamRanges',text,first:true,last:true,limit:4096}).ranges;
        const groups=foldStreamEquations(ranges,text);
        if(groups.map(r=>text.slice(r.start,r.end)).join('')!==text)throw Error('lost formula bytes');
        if(size<=16384){
          if(groups.length!==1||groups[0].partial||groups[0].lines!==3)throw Error('split '+opener+size);
          if(!call({op:'render',text})[0]?.html.includes('mfrac'))throw Error('math missing '+opener+size);
        }else if(!groups.every(r=>r.partial&&r.end-r.start<=4096))throw Error('oversized formula merged');
      }
    }
    for(const [text,meta] of [['$$\n'+'x'.repeat(4700),null],
        ['$$\n'+'x'.repeat(4700)+'\n$$',{fence:'$$',continued:true}],
        ['~~~text\n'+'x'.repeat(4700)+'\n~~~',null]]){
      const ranges=call({op:'streamRanges',text,first:!meta,meta,last:false,limit:4096}).ranges;
      if(!foldStreamEquations(ranges,text).every(r=>r.partial))throw Error('unsafe merge');
    }
  });
  const prefix='x'.repeat(65536-20)+'\n\n';
  const formula='$$\n\\frac{a}{b}\\label{wide}'+' '.repeat(5600)+'\n$$';
  const later='$$w^2$$\n\nSee $\\eqref{wide}$\n\n';
  const gap='Sample paragraph.\n\n'.repeat(15000);
  const at=prefix.length+formula.length+2+gap.length;
  await p.evaluate(async({prefix,formula,gap,later})=>{
    state.inline=true;equationTags='all';
    await webOpen(new File([prefix,formula,'\n\n',gap,later,'tail\n\n'.repeat(380000)],'长公式.md'));
    await flow.jump({page:1,offset:2},undefined,false);
  },{prefix,formula,gap,later});
  await q('#paper mfrac').waitFor();
  assert.equal(await q('#paper math').count(),1);
  await p.evaluate(offset=>flow.jump({page:0,offset}),prefix.length+10);
  assert.equal(await f.inputValue(),formula);
  await f.fill(formula.replace('frac','dfrac'));
  await q('.equation-preview mfrac').waitFor();
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&pageEdits.size===0);
  await k.press('Escape');
  await q('#paper mfrac').waitFor();
  await p.evaluate(pos=>flow.jump({page:Math.floor(pos/PAGE),offset:pos%PAGE},undefined,false),at);
  await p.waitForFunction(()=>document.querySelector('[data-equation]')?.textContent==='(1)');
  assert.match(await q('#paper .math').first().textContent(),/\(2\)/);
  assert.ok(await p.evaluate(()=>flow.store.pieces.length<=3&&!dirty));
});
console.log('complete equations across runs and pages, bounds, undo, numbering and references OK');
