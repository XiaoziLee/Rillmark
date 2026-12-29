import assert from 'node:assert/strict';
import {browserType,test} from './browser.mjs';
import {settings,pdfTool} from './print-pdf.js';

const block=tex=>'$$\n'+tex+'\n$$';
const wide=Array.from({length:20},(_,n)=>'x_{'+(n+1)+'}').join('+');
const source=[
  'Start',
  block('x=1'),
  block('1459='+wide+'+2653'),
  block('3141='+wide+'+5897\\tag{AB}'),
  'End'
].join('\n\n');

async function bounds(q,width){
  return q('#print-document').evaluate((el,width)=>{
    el.style.width=width+'mm';
    const {left,right}=el.getBoundingClientRect();
    const sizes=[...el.querySelectorAll('math[display=block]')].map(math=>{
      const rects=[...math.querySelectorAll('mi,mn,mo,mtext')].map(x=>x.getBoundingClientRect());
      return {
        font:parseFloat(getComputedStyle(math).fontSize),
        left:Math.min(...rects.map(x=>x.left))-left,
        right:right-Math.max(...rects.map(x=>x.right)),
        last:math.querySelector('mtext')?.textContent
      };
    });
    el.style.removeProperty('width');
    return sizes;
  },width);
}

await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'公式.md',text}),source);
  const field=await settings(q);
  await field('paper').selectOption('a5');
  await q('#print-settings [type=submit]').click();
  await p.evaluate(async()=>{
    await document.fonts.load('18px "Latin Modern Math"');
    window.print=()=>{window.requestedPrint=true};
  });
  await q('#export').click();await q('#print').click();
  await p.waitForFunction(()=>window.requestedPrint);
  await p.emulateMedia({media:'print'});
  const narrow=await bounds(q,114);
  assert.equal(narrow.length,3);
  assert.ok(narrow[0].font>16&&narrow[0].font<17);
  for(const sample of narrow.slice(1))assert.ok(sample.font>6&&sample.font<9,JSON.stringify(sample));
  assert.equal(narrow[2].last,'(AB)');
  for(const sample of narrow)assert.ok(sample.left>=-1&&sample.right>=-1,JSON.stringify(sample));
  const wider=await bounds(q,176);
  assert.equal(wider[0].font,narrow[0].font);
  for(const sample of wider.slice(1)){
    assert.ok(sample.font>9&&sample.font<16,JSON.stringify(sample));
    assert.ok(sample.left>=-1&&sample.right>=-1,JSON.stringify(sample));
  }
  if(browserType.name()==='chromium'){
    const pdf=await p.pdf({preferCSSPageSize:true,printBackground:true});
    const xml=pdfTool('pdftotext',['-bbox','-','-'],pdf)?.toString('utf8');
    if(xml){
      assert.equal(xml.match(/<page width=/g)?.length,1);
      const words=[...xml.matchAll(/<word xMin="([^"]+)" yMin="[^"]+" xMax="([^"]+)" yMax="[^"]+">([^<]*)<\/word>/g)];
      const all=words.map(m=>m[3]).join('');
      for(const value of ['1459','2653','3141','5897','(AB)','Start','End'])assert.ok(all.includes(value),all);
      const pageWidth=Number(xml.match(/<page width="([^"]+)"/)[1]);
      const edge=17*72/25.4;
      assert.ok(Math.abs(pageWidth-148*72/25.4)<1);
      for(const [word,x1,x2] of words)assert.ok(+x1>=edge-1&&+x2<=pageWidth-edge+1,word);
    }
  }
  await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
  await p.emulateMedia({media:'screen'});
  assert.deepEqual(await p.evaluate(()=>[state.text,dirty]),[source,false]);
  assert.equal(await q('.rm-measure-equations,.rm-print-equation').count(),0);
  // A second pass from the browser print menu is synchronous.
  await p.emulateMedia({media:'print'});
  await p.evaluate(()=>dispatchEvent(new Event('beforeprint')));
  assert.deepEqual(await bounds(q,114),narrow);
  await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
  await p.emulateMedia({media:'screen'});
  await p.evaluate(async text=>{
    const padding=('<!--'+'p'.repeat(50000)+'-->\n\n').repeat(42);
    window.requestedPrint=false;
    await webOpen(new File([padding,text],'长稿.md'));
  },source.replace('Start\n\n','Start\n\n<!-- pagebreak -->\n\n'));
  await q('#export').click();await q('#print').click();
  await p.waitForFunction(()=>window.requestedPrint,null,{timeout:20000});
  await p.emulateMedia({media:'print'});
  assert.equal(await q('#print-document>.rm-print-break math').count(),1);
  assert.deepEqual(await bounds(q,114),narrow);
  await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
  assert.deepEqual(await p.evaluate(()=>[pageBusy,dirty]),[false,false]);
});
console.log('Printed short and streamed formulas keep their labels, page breaks and narrow-column bounds');
