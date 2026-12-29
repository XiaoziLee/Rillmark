import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

const fixed=(s,eol='\r\n')=>s.padEnd(64-eol.length,' ')+eol;
const head=fixed('| ID | Value | Tail |')+fixed('| --- | :---: | ---: |');
const source=head+Array.from({length:35000},(_,i)=>fixed('| r'+i+' | v'+i+' | t'+i+' |',i%7?'\r\n':'\n')).join('');
async function setup(p){
  await p.evaluate(async text=>{
    await webOpen(new File([text],'长表粘贴.md'));
    window.focusRow=(i,col=1)=>{
      const at=i==null?0:state.text.indexOf('| r'+i+' |');
      if(at<0)throw Error('row not loaded');
      draw(at+2,at+2,{fragmentRow:at,col,still:true});
    };
  },source);
}
async function paste(p,value){
  return p.evaluate(value=>{
    const target=document.activeElement;
    if(target.id!=='stream-grid-selection')throw Error('lost rectangle focus');
    const e=new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:new DataTransfer()});
    e.clipboardData.setData('text/plain',value);
    if(target.dispatchEvent(e))throw Error('paste was not handled');
    return document.querySelector('#toast').textContent;
  },value);
}
async function rectangle(p,k){
  await k.press('Alt+Shift+ArrowDown');
  await p.waitForFunction(()=>paper.querySelectorAll('[aria-selected=true]').length===2&&!flow.reading);
  await k.press('Shift+ArrowRight');
  await p.waitForFunction(()=>paper.querySelectorAll('[aria-selected=true]').length===4);
}
await test(async(p,k,f,q)=>{
  await setup(p);
  const input=q('.table-fragment input:focus');
  await p.evaluate(()=>focusRow(3));
  await input.fill('先前编辑');
  await p.evaluate(()=>focusRow(1021));
  await rectangle(p,k);
  assert.ok(await p.evaluate(()=>flow.store.pieces.length>1));
  await paste(p,'甲|乙\t"引""号"\r\n"制\t表"\t🌏\r\n');
  assert.equal(await input.inputValue(),'甲|乙');
  const pasted=()=>p.waitForFunction(()=>state.text.includes('甲\\|乙')&&state.text.includes('制\t表'));
  await pasted();
  await k.press('Control+z');
  await p.waitForFunction(()=>state.text.includes('v1021')&&state.text.includes('v1022'));
  assert.ok(await p.evaluate(()=>dirty&&state.text.includes('先前编辑')&&!state.text.includes('制\t表')));
  await k.press('Control+y');await pasted();
  await k.press('Escape');
  const download=p.waitForEvent('download');
  await q('#save').click();
  const bytes=await readFile(await (await download).path());
  const expected=source.replace('v3 |','先前编辑 |')
    .replace('v1021 | t1021','甲\\|乙 | 引"号')
    .replace('v1022 | t1022','制\t表 | 🌏');
  assert.ok(bytes.equals(Buffer.from(expected)),'paste must not rewrite mixed line endings or unrelated columns');
});
await test(async(p,k,f,q)=>{
  await setup(p);
  await p.evaluate(()=>focusRow(null,0));
  await rectangle(p,k);
  assert.match(await paste(p,'x\ny'),/行列数/);
  assert.match(await paste(p,'x\ty\nz'),/行列数/);
  assert.match(await paste(p,'a\n'.repeat(513)),/512/);
  assert.match(await paste(p,'字'.repeat(93000)),/256 KiB/);
  assert.match(await paste(p,'a'.repeat(256*1024+1)),/256 KiB/);
  assert.ok(await p.evaluate(()=>!dirty&&!pageEdits.size));
  await paste(p,'编号\t内容\n1\t""');
  assert.ok(await p.evaluate(()=>state.text.startsWith('| 编号 | 内容 | Tail |')&&
    state.text.split('\n')[1].startsWith('| --- | :---: | ---: |')&&
    state.text.split('\n')[2].startsWith('| 1 |  | t0 |')));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  await p.evaluate(()=>focusRow(62));
  await rectangle(p,k);
  await p.evaluate(()=>{
    const fetch=flow.store.fetch,wait=new Promise(resolve=>window.releasePaste=resolve);
    flow.store.fetch=async(...args)=>{await wait;return fetch(...args)};
    window.moving=flow.jump({page:24,offset:10},undefined,false);
  });
  assert.match(await paste(p,'a\tb\nc\td'),/读取/);
  await p.evaluate(async()=>{releasePaste();await moving});
  assert.ok(await p.evaluate(()=>!dirty&&!pageEdits.size));
  assert.equal(await q('#stream-grid-selection').count(),0);
});
await test(async(p,k,f,q)=>{
  await setup(p);
  await p.evaluate(()=>focusRow(61));
  await rectangle(p,k);
  await p.evaluate(()=>{
    const part=flow.store.pieces[0];
    // A stale old projection may look identical after normalizing CRLF.
    pageEdits.set(part.page,{text:part.raw.replace('\r\n','\n'),original:part.raw});
  });
  assert.match(await paste(p,'a\tb\nc\td'),/原文已变化/);
  assert.ok(await p.evaluate(()=>pageEdits.size===1&&pageEdits.get(0).text.includes('v61 | t61')));
});
await test(async(p,k,f,q)=>{
  await setup(p);
  await q('#view').click();await q('#readonly-mode').click();
  await p.getByText('r0',{exact:true}).click({modifiers:['Alt']});
  await p.getByText('v1',{exact:true}).click({modifiers:['Shift']});
  assert.match(await paste(p,'a\tb\nc\td'),/只读/);
  assert.ok(await p.evaluate(()=>state.readOnly&&!dirty&&!pageEdits.size));
});
console.log('long-table TSV paste validates exact shapes, mixed EOL, budgets, stale reads, quoted text and one undo/redo');
