import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {readFile} from 'node:fs/promises';
await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(20000);
  const heading='# 前向 $\\eqref{late}$';
  const macro='$$\n\\newcommand{\\squareit}[1]{#1^2}\n$$';
  const formula='$$\n\\squareit{y}\\label{late}\n$$';
  const source=heading+'\n\n'+macro+'\n\n~~~tex\n$$fake$$\n'+'a'.repeat(2100000)+'\n~~~\n\n'+
    '|量|单位|\n|---|---|\n|$\\squareit{t}$|秒|\n'+'|甲|乙|\n'.repeat(12500)+
    '|末|$\\eqref{late}$|\n\n'+formula+'\n\n式 $\\ref{late}$';
  await q('#inline').click();
  await q('#equation-tags').selectOption('all');
  const pick=p.waitForEvent('filechooser');await q('#open').click();
  await (await pick).setFiles({name:'物理.md',mimeType:'text/markdown',buffer:Buffer.from(source)});
  await q('#paper.continuous').waitFor();
  const disk=async indexed=>{
    const pending=p.waitForEvent('download',{timeout:40000});
    await q('#export').click();await q(indexed?'#export-stream-outline':'#export-stream-html').click();
    if(indexed)await q('#stream-outline-settings [type=submit]').click();
    const html=await readFile(await (await pending).path(),'utf8');
    return p.evaluate(html=>{
      const doc=new DOMParser().parseFromString(html,'text/html');
      return {
        title:doc.querySelector('#rm-outline a')?.textContent,
        jumps:[...doc.querySelectorAll('article [data-equation]')].map(a=>a.getAttribute('href')),
        refs:[...doc.querySelectorAll('article [data-equation]')].map(a=>a.textContent),
        powers:doc.querySelectorAll('article msup').length,
        rows:doc.querySelectorAll('tbody tr').length,
        header:doc.querySelector('h1').textContent,
        labels:doc.querySelectorAll('[id="rm-eq-late"]').length
      };
    },html);
  };
  for(const indexed of [false,true]){
    const result=await disk(indexed);
    assert.deepEqual(result.refs,['(2)','(2)','2']);
    assert.deepEqual(result.jumps,Array(3).fill('#rm-eq-late'));
    assert.equal(result.powers,2);
    assert.equal(result.rows,12502);
    assert.match(result.header,/前向.*\(2\)/);
    if(indexed)assert.equal(result.title,result.header);
    assert.equal(result.labels,1);
  }
  // Drive the same projection the print dialog uses without laying out a
  // 12,502-row print surface. No assumptions about a particular PDF viewer.
  const check=await p.evaluate(async parts=>{
    const make=()=>streamHtml('公式','',()=>{},true,()=>{},true,true);
    const old=make();
    for(const text of parts)old.inspect({text});
    old.prepare();
    let rejected=false;
    try{await old.project({text:'$$x$$'})}catch{rejected=true}
    old.release();
    let html='';
    const printer=streamHtml('公式','',chunk=>html+=chunk,true,()=>{},true,true);
    for(const text of parts)printer.inspect({text});
    printer.prepare();
    for(const text of parts)await printer.project({text});
    await printer.footer();
    const d=new DOMParser().parseFromString(html,'text/html');
    return [rejected,d.querySelector('h1').textContent,d.querySelectorAll('msup').length,
      d.querySelector('p:last-child [data-equation]')?.textContent,pageEdits.size];
  },[heading,macro,formula,'式 $\\ref{late}$']);
  assert.deepEqual(check,[true,'前向 (2)',1,'2',0]);
});
console.log('Continuous TeX tags, macros and forward references across streamed tables, headings, HTML and print OK');
