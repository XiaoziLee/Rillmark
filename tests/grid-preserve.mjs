import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

const original='\ufeff序言\r\n\nA |B| C\r\n:---|:------:|---:\n|甲\\|乙| x |**丙**|  \r\np|q|r\nv|w\r\n\n结尾\r\n';
const read=p=>p.evaluate(()=>serialized());
async function verify(p,k,q,expected){
  assert.equal(await read(p),expected);
  await k.press('Escape');
  await k.press('Control+z');
  assert.equal(await read(p),original);
  assert.equal(await p.evaluate(()=>dirty),false);
  await k.press('Control+Shift+z');
  assert.equal(await read(p),expected);
  const saved=p.waitForEvent('download');
  await q('#save').click();
  assert.ok((await readFile(await (await saved).path())).equals(Buffer.from(expected)));
}
for(const op of ['cell','sparse','paste','clear'])await test(async(p,k,f,q)=>{
  const choose=p.waitForEvent('filechooser');
  await q('#open').click();
  await (await choose).setFiles({name:'保留源码.md',mimeType:'text/markdown',buffer:Buffer.from(original)});
  await p.waitForFunction(()=>state.name==='保留源码.md');
  await q('td').nth(1).click();
  assert.equal(await read(p),original);
  const input=(r,c)=>q('.grid-editor input[data-row="'+r+'"][data-col="'+c+'"]');
  if(op==='cell'){
    await input(1,1).fill('新|稿');
    await verify(p,k,q,original.replace(' x ',' 新\\|稿 '));
  }else if(op==='sparse'){
    await input(3,2).fill('三');
    await verify(p,k,q,original.replace('v|w','v|w| 三 |'));
  }else if(op==='paste'){
    await p.evaluate(()=>{
      const ev=new ClipboardEvent('paste',{clipboardData:new DataTransfer(),bubbles:true,cancelable:true});
      ev.clipboardData.setData('text/plain','替换\t**丙**\r\nq\t第二行');
      if(document.activeElement.dispatchEvent(ev))throw Error('paste bypassed');
    });
    await verify(p,k,q,original.replace(' x ',' 替换 ').replace('q|r','q|第二行'));
  }else{
    await input(2,1).click();
    await k.press('Control+l');await k.press('Delete');
    await verify(p,k,q,original.replace('p|q|r','||||'));
  }
});
console.log('Editing, filling sparse cells, rectangular paste and clear preserve surrounding Markdown and mixed EOL bytes');
