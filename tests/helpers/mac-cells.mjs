import assert from 'node:assert/strict';
import {coldEdge} from './mac-cold-edge.mjs';

export async function macCells(p,k,q){
  const cold=await coldEdge(p,q);
  const cell=q('#paper .grid-editor [data-col]:focus');
  const menu=command=>p.evaluate(command=>rillNative({type:'menu',command}),command);
  const select=(a,b=a,d='backward')=>cell.evaluate((el,r)=>el.setSelectionRange(...r),[a,b,d]);
  const expect=async(value,a,b=a,d)=>{
    await p.waitForFunction(()=>!flow.reading&&!pageBusy&&document.activeElement.matches('.grid-editor [data-col]'));
    assert.deepEqual(await cell.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd,+el.dataset.col]),[value,a,b,1]);
    if(d)assert.equal(await cell.evaluate(el=>el.selectionDirection),d);
  };
  let id=201;
  const open=async(mode,initial)=>{
    const large=mode==='paged',split=large||mode==='fragment';
    const head=(large?'':'\ufeff')+(mode==='dense'||mode==='fragment'?'Memo.\n\n'.repeat(4100):'')+
      '| Index | Sky |\r\n| --- | ---: |\n'+(split?'| 0 | repeat |\r\n'.repeat(610):'')+'| 1 | ';
    const doc=value=>head+value+' |\r\n';
    if(large){
      await cold(doc(initial),id++);await k.press('Meta+End');
      await p.waitForFunction(()=>indexReply&&!flow.reading);await p.evaluate(()=>indexReply());
      await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending')||active?.contextChecked);
    }else{
      await p.evaluate(text=>loadFile({name:'Sky.md',text}),doc(initial));await k.press('Meta+End');
    }
    assert.equal(await cell.evaluate(el=>!!el.closest('.table-fragment')),split);
    return async value=>assert.ok(await p.evaluate(({large,text,changed})=>
      (large?(pageEdits.get(39)?.text??tail):serialized())===text&&dirty===changed,
      {large,text:doc(value),changed:value!==initial}),mode+' cell '+value);
  };
  return {cell,select,expect,open,menu};
}
