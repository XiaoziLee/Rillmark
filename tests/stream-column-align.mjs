import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

const header='| 标识 | 🌏 | 余 |\r\n| :--- | :------: | ---: |\n';
const pad=65536-4-Buffer.byteLength(header.split(':------:')[0]);
const prefix='\ufeff'+'x'.repeat(pad-7)+'\r\n\r\n';
const fixed=i=>{
  const eol=i%3?'\r\n':'\n';
  return ('| r'+i+' | v'+i+' | t'+i+' |').padEnd(64-eol.length,' ')+eol;
};
const small=header+Array.from({length:4500},(_,i)=>fixed(i)).join('');
async function align(k,q,label,active='居中对齐'){
  await k.press('Shift+F10');
  assert.equal(await q('.grid-menu [aria-pressed=true]').textContent(),active);
  await q('.grid-menu').getByText(label,{exact:true}).click();
  return q('#stream-grid-columns');
}
await test(async(p,k,f,q)=>{
  const text=prefix+header+Array.from({length:140000},(_,i)=>fixed(i)).join('')+'\n# End\n';
  assert.ok(Buffer.byteLength(text)>8*1024*1024);
  assert.equal(Buffer.from(text).subarray(65532,65540).toString(),':------:');
  await p.evaluate(async text=>{
    await webOpen(new File([text],'超长对齐.md'));
    await flow.jump({page:24,offset:100},undefined,false);
  },text);
  await p.waitForFunction(()=>!flow.reading&&!paper.hasAttribute('data-context-pending'),null,{timeout:9000});
  await p.evaluate(()=>{
    const at=state.text.indexOf('| r24000 |');
    if(at<0)throw Error('target row unavailable');
    draw(at+2,at+2,{fragmentRow:at,col:1,still:true});
    const fetch=flow.store.fetch;
    window.reads=[];
    flow.store.fetch=async(...args)=>{reads.push(args.slice(0,2));return fetch(...args)};
  });
  const input=q('.table-fragment input:focus');
  await input.evaluate(el=>el.setSelectionRange(1,4,'backward'));
  const box=await align(k,q,'默认对齐');
  const confirm=box.getByText('确认对齐');
  await p.waitForFunction(()=>!!document.querySelector('#stream-grid-columns button:not([autofocus]):enabled'));
  assert.deepEqual(await p.evaluate(()=>reads),[[0,1],[1,1]]);
  assert.ok(await p.evaluate(()=>!dirty&&!pageEdits.size&&pageBusy));
  await confirm.click();
  await p.waitForFunction(()=>document.activeElement.value==='v24000',null,{timeout:9000});
  assert.deepEqual(await input.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection,
    el.closest('td').style.textAlign]),[1,4,'backward','']);
  assert.deepEqual(await p.evaluate(()=>[...pageEdits.keys()]),[0,1]);
  await k.press('Control+z');await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  await k.press('Control+y');await p.waitForFunction(()=>dirty&&pageEdits.size===2);
  await k.press('Escape');
  const ready=p.waitForEvent('download');
  await q('#save').click();
  assert.ok((await readFile(await (await ready).path())).equals(Buffer.from(text.replace(':------:','------'))));
});
await test(async(p,k,f,q)=>{
  await p.evaluate(async text=>{
    await webOpen(new File([text],'密集.md'));
    draw(2,2,{fragmentRow:0,col:1,still:true});
  },small);
  const same=await align(k,q,'居中对齐');
  await same.getByText(/已使用/).waitFor();
  await k.press('Escape');
  assert.ok(await p.evaluate(()=>state.dense&&!dirty));
  await (await align(k,q,'左对齐')).getByText('确认对齐').click();
  assert.equal(await p.evaluate(()=>serialized()),small.replace(':------:',':------'));
  const box=await align(k,q,'右对齐','左对齐');
  await p.waitForFunction(()=>!!document.querySelector('#stream-grid-columns button:not([autofocus]):enabled'));
  await p.evaluate(()=>{
    const button=document.querySelector('#stream-grid-columns button:not([autofocus])');
    loadFile({name:'替换.md',text:'# 新文稿\n',large:false});
    button.click();
  });
  assert.equal(await box.count(),0);
  assert.ok(await p.evaluate(()=>serialized()==='# 新文稿\n'&&!dirty&&!pageBusy&&!pageEdits.size));
});
console.log('header-only alignment crosses a physical split, preserves untouched rows, rejects stale documents and undoes once');
