import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

await test(async p=>{
  const checks=await p.evaluate(()=>{
    const table=(width,height,padding)=>{
      const row=s=>'|'+(s+'|').repeat(width)+'\n';
      return '|'+padding+'|'+('B|').repeat(width-1)+'\n'+row('---')+row('x').repeat(height-1);
    };
    const plan=(source,last=true,meta)=>{
      const rows=call({op:'streamRanges',text:source,limit:4096,last,first:!meta,meta}).ranges;
      const folded=foldStreamBlocks(rows,source,{last});
      if(folded.map(r=>source.slice(r.start,r.end)).join('')!==source)throw Error('missing table data');
      return folded;
    };
    const merged=(text,last=true)=>plan(text,last).some(r=>r.kind==='table'&&!r.partial);
    const pad='x'.repeat(4400);
    const mid=table(2,5,pad);
    const partial='|A|B|\n|---|---|\n|1|2|\n|unfinished';
    const fragment=streamContext(partial,plan(partial,false)[0],null,false);
    const view=document.createElement('section');
    view.innerHTML=fragment.html;
    const rows='|a|b|\n'.repeat(1300);
    const carry={blockKind:'table',tableHead:'|A|B|\n|---|---|'};
    const wide={blockKind:'table',tableHead:table(32,1,'a').trimEnd()};
    const ragged='|x|\n'.repeat(240);
    const preview=streamContext(ragged,plan(ragged,true,wide)[0],wide);
    if(preview.html.includes('<td')||!preview.html.includes(ragged))throw Error('unbounded table preview');
    return [merged(mid),merged(mid,false),merged(mid+'\n\nAfter',false),
      merged(table(4,256,pad)),merged(table(4,257,pad)),merged(table(5,220,pad)),
      merged(table(32,5,pad)),merged(table(33,5,pad)),merged(table(2,5,'x'.repeat(16384))),
      plan(rows,true,carry).every(r=>r.carried&&r.partial),fragment.kind,
      view.querySelectorAll('td').length,view.querySelector('pre')?.textContent];
  });
  assert.deepEqual(checks,[true,false,true,true,false,false,true,false,false,true,'table-fragment',2,'|unfinished']);
});

await test(async(p,k,f,q)=>{
  const head='h'.repeat(4200)+'🌏'+'标题'.repeat(40);
  const wide='v'.repeat(5100)+'末尾';
  const table='| '+head+' | 值 |\r\n| :--- | ---: |\n| '+wide+' | 初稿 |\r\n| 一\\|二 | **三** |';
  const prefix='\ufeff'+'x'.repeat(65536-3-4-2-4200-1)+'\r\n\r\n';
  const source=prefix+table+'\r\n\r\nAfter\n\n'+'tail\n\n'.repeat(360000);
  await p.evaluate(async text=>{
    await webOpen(new File([text],'长表头.md'));
    await flow.jump({page:1,offset:1},undefined,false);
  },source);
  const th=q('#paper th').first();
  const check=async (header,body)=>{
    await th.waitFor();
    assert.equal(await q('#paper table').count(),1);
    assert.ok((await th.textContent())===header,'full header must appear exactly once');
    const cells=await q('#paper td').allTextContents();
    assert.ok(cells[0]===wide,'long body row was truncated');
    assert.deepEqual(cells.slice(1),[body,'一|二','三']);
    assert.equal(await q('#paper .table-fragment,#paper pre').count(),0);
  };
  await check(head,'初稿');
  await th.click();
  const header=q('.grid-editor th input').first();
  assert.equal(await q('.grid-editor input').count(),6);
  assert.ok((await header.inputValue())===head);
  await header.evaluate(el=>el.setSelectionRange(4200,4202));
  await k.insertText('新版');
  await q('.grid-editor td input').nth(1).fill('复核');
  await k.press('Escape');
  const next=head.replace('🌏','新版');
  await check(next,'复核');
  const undo=async()=>{
    await k.press('Control+z');
    await k.press('Escape');
  };
  await undo();await check(next,'初稿');
  await undo();await check(head,'初稿');
  assert.ok(await p.evaluate(()=>!dirty&&pageEdits.size===0));
  for(let i=0;i<2;i++){
    await k.press('Control+y');
    await k.press('Escape');
  }
  await check(next,'复核');
  const download=p.waitForEvent('download');
  await q('#save').click();
  const bytes=await readFile(await (await download).path());
  assert.ok(bytes.equals(Buffer.from(source.replace('🌏','新版').replace('初稿','复核'))));
  assert.ok(await p.evaluate(()=>flow.store.pieces.length<=3&&paper.querySelectorAll('.flow-run').length<12));
},{width:570,height:820});
console.log('whole long header and row at a storage seam, grid budgets, mixed newlines, undo and exact save OK');
