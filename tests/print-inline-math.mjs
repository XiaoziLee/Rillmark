import assert from 'node:assert/strict';
import {browserType,test} from './browser.mjs';
import {settings,printPDF,pdfTool} from './print-pdf.js';

const sum=Array.from({length:17},(_,i)=>'x_{'+(i+1)+'}').join('+');
const source=[
  '# Inline math',
  'Short $x^2$ remains unchanged.',
  'Series $a=1459+'+sum+'+2653$ ends here.',
  '> Quoted **$b=3141+'+sum+'+5897$** in bold.',
  '- Within a list $c=1678+'+sum+'+6124$ and after.',
  '- More text.'
].join('\n\n');

async function layout(q,width){
  return q('#print-document').evaluate((article,width)=>{
    article.style.width=width+'mm';
    const rows=[...article.querySelectorAll('math')].map(math=>{
      const block=math.closest('p,li,blockquote');
      const {left,right}=block.getBoundingClientRect();
      const glyphs=[...math.querySelectorAll('mi,mo,mn')].map(el=>el.getBoundingClientRect());
      const wraps=glyphs.at(-1).top-glyphs[0].top>glyphs[0].height;
      return {font:parseFloat(getComputedStyle(math).fontSize),wraps,
        left:Math.min(...glyphs.map(r=>r.left))-left,right:right-Math.max(...glyphs.map(r=>r.right)),
        line:right-left};
    });
    article.style.removeProperty('width');
    return rows;
  },width);
}

await test(async(p,k,f,q)=>{
  await p.evaluate(text=>{
    state.inline=true;
    loadFile({name:'打印.md',text});
    window.print=()=>{window.didPrint=true};
  },source);
  const field=await settings(q);
  await field('paper').selectOption('a5');
  await q('#print-settings [type=submit]').click();
  await p.evaluate(async()=>{await document.fonts.load('18px "Latin Modern Math"')});
  await q('#export').click();await q('#print').click();
  await p.waitForFunction(()=>window.didPrint);
  await p.emulateMedia({media:'print'});
  const small=await layout(q,114),large=await layout(q,176);
  assert.equal(small.length,4);
  assert.equal(await q('#print-document blockquote strong math').count(),1);
  assert.ok(small[0].font>15&&small[0].font<16&&small[0].font===large[0].font);
  assert.ok(small[2].line<small[1].line&&small[3].line<small[1].line);
  for(const row of [...small,...large]){
    assert.ok(row.left>=-1&&row.right>=-1,JSON.stringify(row));
  }
  for(let i=1;i<small.length;i++){
    // Gecko can wrap the series between operators at full size. Require
    // a genuine second baseline and the original size in that case.
    if(small[i].wraps){
      assert.equal(small[i].font,small[0].font);
      assert.equal(large[i].font,small[0].font);
    }else{
      assert.ok(small[i].font>6&&large[i].font>small[i].font,JSON.stringify([small[i],large[i]]));
    }
  }
  if(browserType.name()==='chromium'){
    const {pdf}=await printPDF(p,'inline-math',1);
    const xml=pdfTool('pdftotext',['-bbox','-','-'],pdf)?.toString('utf8');
    if(xml){
      const words=[...xml.matchAll(/<word xMin="([^"]+)" yMin="[^"]+" xMax="([^"]+)" yMax="[^"]+">([^<]*)<\/word>/g)];
      const text=words.map(m=>m[3]).join('');
      for(const phrase of ['Series','1459','2653','endshere','Quoted','3141','5897','inbold','1678','6124','andafter','Moretext']){
        assert.ok(text.includes(phrase),text);
      }
      const width=Number(xml.match(/<page width="([^"]+)"/)[1]),edge=17*72/25.4;
      assert.ok(Math.abs(width-148*72/25.4)<1);
      for(const [word,x1,x2] of words)assert.ok(+x1>=edge-1&&+x2<=width-edge+1,word);
    }
  }
  await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
  await p.emulateMedia({media:'screen'});
  assert.equal(await q('.rm-measure-equations,#print-document').count(),0);
  assert.deepEqual(await p.evaluate(()=>[state.text,dirty,!!paper.querySelector('[style*="--rm-print-limit"]')]),[source,false,false]);
  // Browser print and streamed print use different entry points.
  await p.emulateMedia({media:'print'});
  await p.evaluate(()=>dispatchEvent(new Event('beforeprint')));
  assert.deepEqual(await layout(q,114),small);
  await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
  await p.emulateMedia({media:'screen'});
  await p.evaluate(async text=>{
    const padding=('<!--'+'z'.repeat(50000)+'-->\n\n').repeat(42);
    window.didPrint=false;
    await webOpen(new File([padding,text],'行内长稿.md'));
  },source);
  await q('#export').click();await q('#print').click();
  await p.waitForFunction(()=>window.didPrint,null,{timeout:20000});
  await p.emulateMedia({media:'print'});
  assert.deepEqual(await layout(q,114),small);
  await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
  assert.deepEqual(await p.evaluate(()=>[pageBusy,dirty]),[false,false]);
});
console.log('Inline print math follows paragraph, quote and list widths without changing the live text');
