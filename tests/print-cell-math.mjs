import assert from 'node:assert/strict';
import {browserType,test} from './browser.mjs';
import {settings,printPDF,pdfTool} from './print-pdf.js';

const series=(x,n)=>'$'+x+'='+Array.from({length:n},(_,i)=>'x_{'+(i+1)+'}').join('+')+'$';
const source=[
  '# Table math',
  '| Short $a$ | '+series('h',9)+' |',
  '| :---- | ----: |',
  '| Mid | **'+series('m',8)+'** |',
  '| Two | $x$ and $y$ |',
  '',
  '| Group | B | C | D | E |',
  '| :--- | ---: | :---: | ---: | :---: |',
  '| '+series('k',5)+' | '+series('b',5)+' | $c$ | '+series('d',5)+' | $e$ |',
  '',
  'End'
].join('\n');
const values=(q,width)=>q('#print-document').evaluate((article,width)=>{
  article.style.width=width+'mm';
  const rows=[...article.querySelectorAll('table math')].map(math=>{
    const cell=math.closest('th,td'),css=getComputedStyle(cell),area=cell.getBoundingClientRect();
    const rects=[...math.querySelectorAll('mi,mo,mn')].map(x=>x.getBoundingClientRect());
    const wraps=rects.at(-1).top-rects[0].top>rects[0].height;
    return {wraps,name:math.querySelector('mi').textContent,font:parseFloat(getComputedStyle(math).fontSize),
      align:css.textAlign,left:Math.min(...rects.map(r=>r.left))-area.left-parseFloat(css.paddingLeft),
      right:area.right-parseFloat(css.paddingRight)-Math.max(...rects.map(r=>r.right))};
  });
  article.style.removeProperty('width');
  return rows;
},width);

await test(async(p,k,f,q)=>{
  await p.evaluate(text=>{
    state.inline=true;
    loadFile({name:'表格.md',text});
  },source);
  const field=await settings(q);
  await field('paper').selectOption('a5');
  await field('tableColumns').selectOption('3');
  await q('#print-settings [type=submit]').click();
  await p.evaluate(async()=>{await document.fonts.load('18px "Latin Modern Math"')});
  await p.emulateMedia({media:'print'});
  await p.evaluate(()=>dispatchEvent(new Event('beforeprint')));
  const narrow=await values(q,114),wide=await values(q,176);
  assert.equal(await q('#print-document table').count(),3);
  assert.equal(narrow.map(v=>v.name).join(''),'ahmxykbckde');
  for(const row of [...narrow,...wide]){
    assert.ok(row.left>=-1&&row.right>=-1,JSON.stringify(row));
  }
  for(let i=0;i<narrow.length;i++){
    const {font,name,align}=narrow[i];
    if('hmkbd'.includes(name)&&!narrow[i].wraps)assert.ok(font>5&&font<wide[i].font,JSON.stringify([narrow[i],wide[i]]));
    else assert.ok(font>14&&font===wide[i].font,name);
    if('hmbd'.includes(name))assert.equal(align,'right');
  }
  assert.equal(await q('#print-document td strong math').count(),1);
  assert.equal(await q('#print-document td .rm-print-line:has(math+math)').count(),1);
  assert.equal(await q('#print-document .rm-print-line .rm-print-line').count(),0);
  if(browserType.name()==='chromium'){
    const {pdf}=await printPDF(p,'cell-math',1);
    const xml=pdfTool('pdftotext',['-bbox','-','-'],pdf)?.toString('utf8');
    if(xml){
      const labels=xml.replace(/<[^>]+>/g,'').replace(/\s/g,'');
      for(const word of ['Short','Mid','Two','End'])assert.ok(labels.includes(word),labels);
      assert.equal(labels.split('Group').length,3);
      const width=Number(xml.match(/<page width="([^"]+)"/)[1]),edge=17*72/25.4;
      for(const [word,x1,x2] of xml.matchAll(/<word xMin="([^"]+)" yMin="[^"]+" xMax="([^"]+)"/g))
        assert.ok(+x1>=edge-1&&+x2<=width-edge+1,word);
    }
  }
  await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
  assert.deepEqual(await p.evaluate(()=>[state.text,dirty,!!paper.querySelector('.rm-print-line')]),[source,false,false]);
});
console.log('Table formulas adapt to cell padding, repeated key columns, alignment and the final print width');
