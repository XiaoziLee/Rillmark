import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(30000);
  const lead='[^乙]: 先定义 **乙**\n\n第一处[^甲]，缺少[^无]。\n\n';
  const text=lead+'~~~md\n[^假]: 被忽略\n'+'x'.repeat(2100000)+'\n~~~\n\n'+
    '# 标题[^乙]\n\n| 项[^甲] | 备注 |\n| --- | --- |\n'+
    '| 甲 | 示例 |\n'.repeat(12500)+'| 乙 | 末行[^乙] |\n\n[^甲]: 后定义\n\n[^甲]: 重复项\n\n尾部[^甲]';
  const pick=p.waitForEvent('filechooser');await q('#open').click();
  await (await pick).setFiles({name:'跨段脚注.md',mimeType:'text/markdown',buffer:Buffer.from(text)});
  await q('#paper.continuous').waitFor();
  for(const indexed of [false,true]){
    const pending=p.waitForEvent('download',{timeout:60000});
    await q('#export').click();await q(indexed?'#export-stream-outline':'#export-stream-html').click();
    if(indexed)await q('#stream-outline-settings [type=submit]').click();
    const html=await readFile(await (await pending).path(),'utf8');
    const result=await p.evaluate(html=>{
      const doc=new DOMParser().parseFromString(html,'text/html');
      const all=s=>Array.from(doc.querySelectorAll(s));
      const links=all('a.footnote-ref,a.footnote-back');
      return {
        refs:all('a.footnote-ref').map(a=>[a.id,a.textContent]),
        back:all('a.footnote-back').map(a=>a.getAttribute('href')),
        targets:all('[role=doc-footnote]').map(el=>el.id),
        anchors:links.every(a=>doc.querySelectorAll(a.getAttribute('href')).length===1),
        unresolved:doc.querySelector('article p:not(aside p)').textContent,
        title:doc.querySelector('#rm-outline a')?.textContent,
        rows:all('tbody tr').length,
        repeated:all('aside').at(-1).textContent
      };
    },html);
    assert.deepEqual(result.refs,[['rm-noteref-1-1','1'],['rm-noteref-2-1','2'],['rm-noteref-1-2','1'],
      ['rm-noteref-2-2','2'],['rm-noteref-1-3','1']]);
    assert.deepEqual(result.back,['#rm-noteref-2-1','#rm-noteref-2-2','#rm-noteref-1-1','#rm-noteref-1-2','#rm-noteref-1-3']);
    assert.deepEqual(result.targets,['rm-note-2','rm-note-1']);
    assert.ok(result.anchors);
    assert.equal(result.rows,12501);
    assert.match(result.unresolved,/缺少\[\^无\]/);
    assert.match(result.repeated,/重复项/);
    if(indexed)assert.equal(result.title,'标题2');
  }
  const print=await p.evaluate(async()=>{
    const parts=['首段[^x]','次段[^y]','[^x]: 第一','[^y]: 第二'];
    let html='';
    const doc=streamHtml('测试','',s=>html+=s,true,()=>{},true,true);
    for(const text of parts)doc.inspect({text});
    doc.prepare();
    for(const text of parts)await doc.project({text});
    await doc.footer();
    const snap=new DOMParser().parseFromString(html,'text/html');
    const stale=streamHtml('测试','',()=>{});
    stale.inspect({text:parts[0]});stale.prepare();
    let rejected=false;
    try{await stale.footer()}catch{rejected=true}
    return [Array.from(snap.querySelectorAll('a.footnote-ref'),el=>el.textContent),rejected,pageEdits.size];
  });
  assert.deepEqual(print,[['1','2'],true,0]);
});
console.log('Whole-file footnote links, backlinks, duplicate definitions, missing labels, print, outline and long table header');
