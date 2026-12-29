import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

const fixed=(line,eol='\r\n')=>line.padEnd(64-eol.length,' ')+eol;
const count=5000;
const build=swapped=>{
  const row=(a,b,c,eol)=>fixed('| '+(swapped?c:a)+' | '+b+' | '+(swapped?a:c)+' |',eol);
  return row('ID','Value','Tail')+row('---',':---:','---:','\n')+
    Array.from({length:count},(_,i)=>row('r'+i,i===1219?'甲\\|乙🌏':'**v'+i+'**','t'+i,i%3?'\r\n':'\n')).join('');
};
const sameHeader=fixed('| ID | Value | Tail |')+fixed('| --- | :---: | ---: |','\n');

for(const large of [false,true])await test(async(p,k,_f,q)=>{
  p.setDefaultTimeout(10000);
  const prefix=large?'\ufeff'+sameHeader+fixed('| 无关 | 原文 | 保留 |')+'\n':'\ufeff';
  const tail='\n'+sameHeader+fixed('| 另一张 | 表格 | 保留 |')+'\n'+(large?'z'.repeat(2100000):'');
  const source=prefix+build(false)+tail;
  await p.evaluate(async({source,large})=>{
    await webOpen(new File([source],'长表拖放.md'));
    if(large)await flow.jump({page:2,offset:1024},undefined,false);
  },{source,large});
  await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending')&&!flow.reading);
  await p.evaluate(large=>{
    if(state.large!==large||!large&&!state.dense)throw Error('Expected a fragmented table');
    const at=large?state.text.indexOf('| r2300 |'):0;
    if(at<0)throw Error('Expected row missing');
    draw(at+2,at+2,{fragmentRow:at,col:large?0:1,still:true});
  },large);
  const cell=q('.table-fragment input:focus');
  assert.equal(await cell.inputValue(),large?'r2300':'Value');
  if(large)await cell.fill('改2300');
  await cell.evaluate(el=>el.setSelectionRange(0,2,'backward'));
  const grips=q('.table-fragment .grid-editor .grid-column');
  assert.equal(await grips.count(),3);
  assert.equal(await grips.first().evaluate(el=>!!el.closest('[data-repeated]')),large);
  const box=q('#stream-grid-columns'),confirm=box.getByText('确认移动列');
  async function drag(cancel=false){
    await grips.first().scrollIntoViewIfNeeded();
    await p.waitForFunction(()=>!flow.reading);
    const center=async i=>{
      const b=await grips.nth(i).boundingBox();
      return [b.x+b.width/2,b.y+b.height/2];
    };
    await p.mouse.move(...await center(0));await p.mouse.down();
    await p.mouse.move(...await center(2),{steps:6});
    assert.equal(await q('.grid-drop').count(),1);
    if(cancel)await k.press('Escape');
    await p.mouse.up();
    assert.equal(await q('.grid-drop').count(),0);
    if(!cancel){
      await box.getByText('第 1 列与第 3 列互换').waitFor();
      await box.getByText(/5000 个数据行/).waitFor();
    }
  }
  await drag(true);assert.equal(await box.count(),0);
  await drag();await k.press('Escape');
  assert.deepEqual(await cell.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd,el.selectionDirection]),
    [large?'改2300':'Value',0,2,'backward']);
  await drag();
  await p.evaluate(()=>pageChanged.forEach(fn=>fn(null)));
  await confirm.click();
  assert.match(await q('#toast').textContent(),/变化/);
  assert.equal(await cell.inputValue(),large?'改2300':'Value');
  await drag();await confirm.click();
  await p.waitForFunction(()=>active?.fragmentCell?.input.dataset.col==='2');
  assert.equal(await cell.inputValue(),large?'改2300':'ID');
  if(large)assert.deepEqual(await cell.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]),
    [0,2,'backward']);
  await k.press('Control+z');
  await p.waitForFunction(large=>!flow.reading&&(large?pageEdits.size===1:!dirty),large);
  const edit=text=>large?text.replace('| r2300 |','| 改2300 |'):text;
  assert.ok(await p.evaluate(async text=>state.large
    ?new TextDecoder('utf-8',{ignoreBOM:true}).decode(await patchedWebDocument(browserFile,sortedPatches()).arrayBuffer())===text
    :serialized()===text,edit(source)));
  await k.press('Control+y');
  await p.waitForFunction(large=>!flow.reading&&(large?pageEdits.size>1:dirty),large);
  await k.press('Escape');
  const download=p.waitForEvent('download');
  await q('#save').click();
  const actual=await readFile(await (await download).path());
  assert.ok(actual.equals(Buffer.from(edit(prefix+build(true)+tail))));
});
console.log('Column grips swap whole fragmented tables with focus, cancellation, stale guards and byte-accurate undo');
