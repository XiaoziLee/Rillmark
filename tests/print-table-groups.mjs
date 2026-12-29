import assert from 'node:assert/strict';
import {browserType,test} from './browser.mjs';
import {pdfTool,settings} from './print-pdf.js';

const names=Array.from({length:31},(_,i)=>'C'+String(i+1).padStart(2,'0'));
const row=data=>'|'+data.join('|')+'|';
const table=[row(['编号',...names.map(n=>'标题'+n)]),
  row(['---',...names.map(()=> '---:')]),
  row(['**R1**',...names.map(n=>'A'+n)]),row(['R2',...names.map(n=>'B'+n)])].join('\n');
const source=['# 表格','<!-- pagebreak -->',table,'末尾文字'].join('\n\n');
const material=async p=>p.evaluate(()=>{
  const tables=[...document.querySelectorAll('#print-document table')];
  const rows=tables.map(t=>[...t.rows].map(r=>[...r.cells].map(c=>c.textContent)));
  const visual=tables.every(t=>t.querySelector('strong')&&
    t.rows[1].cells[1].style.textAlign==='right');
  return {rows,visual};
});
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'样张.md',text}),source);
  const field=await settings(q);
  assert.equal(await field('tableColumns').inputValue(),'');
  await field('paper').selectOption('a5');
  await field('tableColumns').selectOption('6');
  await q('#print-settings .convert-presets summary').click();
  await q('#print-settings .preset-name input').fill('宽表');await k.press('Enter');
  await field('resetOptions').click();
  assert.equal(await field('tableColumns').inputValue(),'');
  await q('#print-settings .preset-list button').click();
  assert.equal(await field('tableColumns').inputValue(),'6');
  await q('#print-settings [type=submit]').click();
  await p.emulateMedia({media:'print'});
  await p.evaluate(()=>dispatchEvent(new Event('beforeprint')));
  const {rows,visual}=await material(p);
  assert.equal(visual,true);
  assert.equal(rows.length,7);
  for(const group of rows){
    assert.equal(group[0][0],'编号');
    assert.equal(group[1][0],'R1');
    assert.equal(group[2][0],'R2');
    assert.ok(group.every(row=>row.length<=6));
  }
  assert.deepEqual(rows.flatMap(group=>group[1].slice(1)),names.map(n=>'A'+n));
  assert.deepEqual(rows.flatMap(group=>group[2].slice(1)),names.map(n=>'B'+n));
  assert.equal(await q('#print-document table.rm-print-break').count(),1);
  const fit=await q('#print-document').evaluate(page=>{
    page.style.width='114mm';
    const right=page.getBoundingClientRect().right;
    const fits=[...page.querySelectorAll('th:last-child,td:last-child')].every(cell=>{
      const range=document.createRange();range.selectNodeContents(cell);
      return range.getBoundingClientRect().right<=right+1;
    });
    page.style.removeProperty('width');
    return fits;
  });
  assert.equal(fit,true);
  if(browserType.name()==='chromium'){
    const pdf=await p.pdf({preferCSSPageSize:true});
    const body=pdfTool('pdftotext',['-layout','-','-'],pdf)?.toString('utf8');
    if(body)for(const marker of names){
      for(const prefix of ['A','B'])assert.equal(body.split(prefix+marker).length,2,prefix+marker);
    }
  }
  await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
  await p.emulateMedia({media:'screen'});
  assert.deepEqual(await p.evaluate(()=>[state.text,dirty]),[source,false]);
  assert.deepEqual(await p.evaluate(()=>{
    const parent=document.createElement('article');
    const example='<table><thead><tr><th id="a">首</th><th>1</th><th>2</th><th>3</th></tr></thead>'+
      '<tbody><tr><td><strong id="b">甲</strong></td><td>乙</td><td>丙</td><td>丁</td></tr></tbody></table>';
    parent.innerHTML=example;
    groupPrintTables(parent,3);
    const result=[parent.querySelectorAll('table').length,parent.querySelectorAll('[id]').length];
    parent.innerHTML=example.replace('首','甲'.repeat(2*1024*1024+1));
    result.push(groupPrintTables(parent,3),parent.querySelectorAll('table').length);
    parent.innerHTML=example.replace('<td>乙','<td colspan="2">乙');
    result.push(groupPrintTables(parent,3),parent.querySelectorAll('table').length);
    parent.innerHTML=example;printExportOptions.breaks(parent,false);
    result.push(parent.querySelectorAll('table').length);
    return result;
  }),[2,2,1,1,1,1,1]);
  await p.evaluate(async text=>{
    window.print=()=>window.printed=true;
    const padding=('<!--'+'p'.repeat(50000)+'-->\n\n').repeat(42);
    await webOpen(new File([padding,text],'长稿.md'));
  },source);
  await q('#export').click();await q('#print').click();
  await p.waitForFunction(()=>window.printed,null,{timeout:20000});
  assert.deepEqual(await material(p),{rows,visual});
  await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
  assert.deepEqual(await p.evaluate(()=>[pageBusy,dirty]),[false,false]);
});
console.log('Print wide tables in column groups with stable row keys, IDs, page breaks and bounded duplication');
