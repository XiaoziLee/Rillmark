import {test} from './browser.mjs';
import {coldEdge} from './helpers/mac-cold-edge.mjs';
import assert from 'node:assert/strict';

async function startScan(p,q,line){
  const open=await coldEdge(p,q);
  await p.evaluate(line=>{
    const base=edgePage;
    window.edgePage=i=>i?base(i):(line+'\n\n').padEnd(PAGE-2,'a')+'\n\n';
  },line);
  await open('[bay]: #Harbor\n\n## Harbor');
  await p.evaluate(pos=>{
    const store=flow.store,fetch=store.fetch;
    window.batches=[];
    store.fetch=async(first,n,...args)=>{
      if(n===4)batches.push(first);
      if(first===4&&n===4&&!window.resumeBay)await new Promise(r=>window.resumeBay=r);
      return fetch(first,n,...args);
    };
    draw(pos);
    window.original=active.field;
    window.fraction=paper.querySelector('.inline-sheet mfrac');
  },line.length);
}

await test(async(p,k,f,q)=>{
  const line='Morning [tide][bay] $\\frac{3}{4}$ **cliff**';
  await startScan(p,q,line);
  await p.waitForFunction(()=>!!window.resumeBay);
  await k.insertText('🌊');
  await f.evaluate(el=>el.setSelectionRange(el.value.indexOf('cliff'),el.value.indexOf('cliff')+5,'backward'));
  await p.evaluate(()=>resumeBay());
  const link=q('.inline-sheet a');
  await link.waitFor({timeout:6500});
  const at=line.indexOf('cliff');
  assert.deepEqual(await p.evaluate(()=>[active.field===original,original===document.activeElement,
    original.value,original.selectionStart,original.selectionEnd,original.selectionDirection,
    fraction.isConnected,dirty,pageEdits.size]),[true,true,line+'🌊',at,at+5,'backward',true,true,1]);
  const before=await p.evaluate(()=>batches.length);
  await k.type('harbor');
  assert.equal(await link.textContent(),'tide');
  assert.deepEqual(await p.evaluate(()=>[fraction.isConnected,original.value,batches.length]),
    [true,line.replace('cliff','harbor')+'🌊',before]);
  await k.press('Escape');
  await q('#paper a[data-heading="Harbor"]').waitFor();
  assert.ok(await p.evaluate(()=>batches.filter(n=>n===0).length===1));
  await p.evaluate(()=>flow.jump({page:39,offset:2}));
  await f.fill('[bay]: #NewHarbor');
  await k.press('Escape');
  await p.evaluate(()=>flow.jump({page:0,offset:0},undefined,false));
  await q('#paper a[data-heading="NewHarbor"]').waitFor({timeout:6500});
  assert.equal(await q('#paper a[data-heading="Harbor"]').count(),0);
});

await test(async(p,k,f,q)=>{
  const line='Morning $\\sqrt[3]{8}$ and `n[0]`';
  await startScan(p,q,line);
  await k.type(' now');
  await q('.inline-sheet mroot').waitFor();
  await p.waitForTimeout(350);
  assert.deepEqual(await p.evaluate(()=>batches),[]);
  await k.insertText(' [water][bay]');
  await p.waitForFunction(()=>!!window.resumeBay);
  await p.evaluate(()=>{
    const text='Other [water][bay] $x$';
    loadFile({name:'Other.md',text});draw(text.length);
    window.other=active.field;resumeBay();
  });
  await p.waitForTimeout(220);
  assert.deepEqual(await p.evaluate(()=>[other===active.field,serialized(),dirty,
    paper.querySelectorAll('.inline-sheet a').length]),[true,'Other [water][bay] $x$',false,0]);
});

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const line='[Tide][bay] and $x$';
  await p.evaluate(line=>{
    const old=call;window.scans=0;
    call=r=>{if(r.op==='scanReferences')scans++;return old(r)};
    loadFile({name:'Dense.md',text:line+'\n\n'+'paragraph\n\n'.repeat(3100)+'[bay]: #Harbor'});
    draw(line.length);
  },line);
  await q('.inline-sheet a').waitFor();
  await k.type(' test');
  assert.deepEqual(await p.evaluate(()=>[state.dense,scans,active.field.value,referenceIndex.select('[bay]')?.bay[0]]),
    [true,1,line+' test','#Harbor']);
  await f.fill('[bay]: #Water');
  assert.equal(await p.evaluate(()=>referenceIndex.select('[bay]')?.bay[0]),undefined);
  await k.press('Escape');
  await p.evaluate(()=>draw(state.text.indexOf('paragraph')+3));
  await k.insertText(' [test][bay] ');
  await q('.inline-sheet a').waitFor();
  assert.equal(await p.evaluate(()=>referenceIndex.select('[bay]').bay[0]),'#Water');
});
console.log('Distant definitions resolve during Mac edits without moving the selection, losing TeX, or reusing changed destinations');
