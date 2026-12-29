import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {startPreedit} from './helpers/preedit.mjs';

// Neighbour prefetch starts just before the editor opens. Its result must
// never dispose of the grid containing a live selection or pending IME text.
for(const ime of [false,true])await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.requests=[];
    window.ipc={postMessage:raw=>requests.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(async()=>{
    const table='| H | W |\n| --- | --- |\n| '+'v'.repeat(4800)+' | editable |\n\nAfter\n\n';
    const text='x'.repeat(PAGE-table.length-2)+'\n\n'+table;
    rillNative({type:'opened',name:'table.md',page:0,next:PAGE,offset:0,size:42*PAGE,documentId:8,text,large:true});
    await flow.jump({page:0,offset:PAGE-28},undefined,false);
  });
  await p.waitForFunction(()=>requests.some(r=>r.op==='readWindow'));
  await q('#paper td').nth(1).click();
  const cell=q('.grid-editor td input').nth(1);
  await cell.evaluate(el=>{el.setSelectionRange(2,6);window.selectedCell=el});
  assert.ok(await cell.evaluate(el=>{
    const field=el.getBoundingClientRect(),view=scrollPane.getBoundingClientRect();
    return field.bottom<=view.bottom+1&&field.top>=view.top-1;
  }),'the focused input must remain visible when the wrapped table collapses');
  const input=ime&&await startPreedit(p);
  if(ime)await input.compose('wen');
  const tick=()=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
  await p.evaluate(()=>{
    const {id,first,count,documentId}=requests.find(r=>r.op==='readWindow');
    const pages=Array.from({length:count},(_,i)=>({page:first+i,text:'More. \n\n'.repeat(8192),
      offset:(first+i)*PAGE,next:(first+i+1)*PAGE}));
    rillNative({type:'windowData',id,documentId,pages});
  });
  await tick();
  assert.ok(await p.evaluate(()=>document.activeElement===selectedCell&&selectedCell.isConnected&&!dirty));
  if(ime){
    assert.ok(await p.evaluate(()=>composing));
    assert.equal(await p.evaluate(()=>flow.jump({page:2,offset:0})),false);
    await input.commit('文');
  }else await k.insertText('文');
  await tick();
  assert.ok(await p.evaluate(()=>document.activeElement===selectedCell&&!composing&&dirty));
  assert.equal(await cell.inputValue(),'ed文le');
  await k.press('Escape');
  await p.waitForFunction(()=>flow.store.pieces.length===3);
  assert.equal(await q('#paper td').nth(1).textContent(),'ed文le');
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&pageEdits.size===0);
  await k.press('Escape');
  assert.equal(await q('#paper td').nth(1).textContent(),'editable');
});
console.log('late neighbouring pages preserve grid selection and composing text, resume after Escape and undo once');
