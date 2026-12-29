import assert from 'node:assert/strict';
import {test} from './browser.mjs';

for(const large of [false,true])await test(async(p,k,_f,q)=>{
  p.setDefaultTimeout(10000);
  const header='\ufeff| ID | 数据 | 备注 |\r\n|:---|:---:|---:|\n';
  const row=i=>'| r'+i+' | 值'+i+' | '+(i%3?'甲\\|乙':'**月🌙**')+' |'+' '.repeat(45+i%7);
  const tail=large?'\r\n\n后文\n\n'+'z'.repeat(2100000):'';
  const source=(a,b)=>header+Array.from({length:5000},(_,i)=>
    row(i===a?b:i===b?a:i)+(i===4999?'':['\r\n','\n','\r'][i%3])).join('')+tail;
  await p.evaluate(async({text,large})=>{
    await webOpen(new File([text],'行互换.md'));
    if(large)await flow.jump({page:1,offset:1500},undefined,false);
  },{text:source(),large});
  await p.waitForFunction(()=>!flow.reading&&!paper.hasAttribute('data-context-pending')&&
    blocks.some(b=>b.gridPart&&b.node?.isConnected));
  if(large){
    await p.evaluate(()=>blocks.find(b=>b.gridPart).node.scrollIntoView({block:'end'}));
    await p.waitForFunction(()=>!flow.reading&&blocks.filter(b=>b.gridPart&&b.node?.isConnected).length>1);
  }
  const [from,to]=await p.evaluate(large=>{
    const parts=blocks.filter(b=>b.gridPart&&b.node?.isConnected&&b.node.querySelector('table')?.rows.length>5);
    const head=parts[0],tail=large?parts[1]:head;
    const lines=streamTable.rows(head);
    const first=streamTable.lineAt(head,head.node.querySelector('table').rows[large?lines.length-2:1].cells[0]);
    const last=streamTable.lineAt(tail,tail.node.querySelector('table').rows[3].cells[0]);
    const id=line=>Number(/^\| r(\d+) /.exec(line.text)[1]);
    draw(first.start+1,first.start+1,{fragmentRow:first.start,col:1,still:true});
    return [id(first),id(last)];
  },large);
  const active=q('.table-fragment input:focus');
  assert.equal(await active.inputValue(),'值'+from);
  await active.evaluate(el=>el.setSelectionRange(0,1,'backward'));
  const first=q('.table-fragment .grid-editor td:first-child').filter({hasText:new RegExp('^r'+from+'$')});
  const grip=first.locator('.grid-row');
  assert.equal(await q('.table-fragment th .grid-row').count(),0);
  await grip.evaluate(el=>el.scrollIntoView({block:'center'}));
  await p.waitForFunction(()=>!flow.reading);
  const dest=q('.table-fragment td:first-child').filter({hasText:new RegExp('^r'+to+'$')});
  assert.equal(await dest.evaluate(el=>!el.closest('.grid-editor')),large);
  async function drag(interrupt){
    const center=async el=>{const r=await el.boundingBox();return [r.x+r.width/2,r.y+r.height/2]};
    await p.mouse.move(...await center(grip));await p.mouse.down();
    await p.mouse.move(...await center(dest),{steps:6});
    assert.equal(await q('.table-fragment .grid-drop').count(),1);
    if(interrupt==='cancel')await k.press('Escape');
    if(interrupt==='ime')await active.dispatchEvent('compositionstart');
    if(interrupt==='saving')await p.evaluate(()=>{pendingSave={large:true,live:true}});
    await p.mouse.up();
    if(interrupt==='ime')await active.dispatchEvent('compositionend');
    if(interrupt==='saving')await p.evaluate(()=>{pendingSave=null});
    assert.equal(await q('.grid-drop').count(),0);
  }
  const exact=async text=>assert.ok(await p.evaluate(async text=>state.large?
    new TextDecoder('utf-8',{ignoreBOM:true}).decode(await patchedWebDocument(browserFile,sortedPatches()).arrayBuffer())===text
    :serialized()===text,text));
  for(const mode of ['cancel','ime','saving']){
    await drag(mode);await exact(source());
    assert.ok(await p.evaluate(()=>!dirty&&!composing));
  }
  await drag();await exact(source(from,to));
  assert.deepEqual(await active.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd,el.selectionDirection]),
    ['值'+from,0,1,'backward']);
  await k.press('Control+z');await p.waitForFunction(()=>!flow.reading&&!dirty);await exact(source());
  await k.press('Control+y');await p.waitForFunction(()=>!flow.reading&&dirty);await exact(source(from,to));
});
console.log('Row grips exchange only real rows, including a mounted fragment boundary, with exact undo');
