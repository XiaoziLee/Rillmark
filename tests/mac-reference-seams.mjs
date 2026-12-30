import {test} from './browser.mjs';
import {coldEdge} from './helpers/mac-cold-edge.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const open=await coldEdge(p,q);
  await p.evaluate(()=>{
    const original=edgePage,bytes=s=>new TextEncoder().encode(s).length;
    const head=s=>s+'\n\n'+'a'.repeat(PAGE-4-bytes(s))+'\n\n';
    const tail=s=>'b'.repeat(PAGE-2-bytes(s))+'\n\n'+s;
    const data=new Map([
      [0,head('See [one][海🌊湾], [two][lake] and [three][bay].')],
      [4,tail('~~~md\n')],
      [6,head('[海🌊湾]: #Code\n~~~')],
      [7,tail('[海🌊')],[8,head('湾]: #Sea "High tide"')],
      [15,tail('[lake]')],[16,head(': #Lake')],
      [23,tail('[bay]: #Har')],[24,head('bor "Evening"')],
    ]);
    window.edgePage=i=>data.get(i)??original(i);
  });
  await open('[海🌊湾]: #Duplicate\n\n[lake]: #Duplicate\n\n[bay]: #Duplicate\n');
  await p.waitForFunction(()=>paper.querySelectorAll('a[data-heading]').length===3);
  assert.deepEqual(await q('#paper a[data-heading]').evaluateAll(links=>links.map(a=>[a.textContent,a.dataset.heading])),
    [['one','Sea'],['two','Lake'],['three','Harbor']]);
  assert.deepEqual(await p.evaluate(()=>[referenceIndex.select('[海🌊湾]')['海🌊湾'][1],
    referenceIndex.select('[bay]').bay[1],dirty,pageEdits.size]),['High tide','Evening',false,0]);
});
console.log('Reference labels, delimiters and destinations can straddle Mac page boundaries');
