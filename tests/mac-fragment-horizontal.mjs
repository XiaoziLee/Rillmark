import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {coldEdge} from './helpers/mac-cold-edge.mjs';

await test(async(p,k,f,q)=>{
  const cold=await coldEdge(p,q);
  const row=(i,name='月🌙\\|光',power='$x^2$')=>'| '+i+' | '+name+' | '+power+' |';
  const table='| Item | Name | Power |\n| --- | --- | --- |\n'+
    Array.from({length:620},(_,i)=>row(i)).join('\n')+'\n';
  const cell=q('.table-fragment input:focus');
  const expect=async(i,col,value,at)=>{
    await p.waitForFunction(()=>!pageBusy&&!flow.reading&&active?.fragmentCell?.input===document.activeElement);
    assert.deepEqual(await cell.evaluate(el=>{
      const b=el.getBoundingClientRect(),pane=scrollPane.getBoundingClientRect(),tr=el.closest('tr');
      return [+el.dataset.col===0?el.value:tr.cells[0].textContent,+el.dataset.col,el.value,
        el.selectionStart,el.selectionEnd,b.bottom>pane.top&&b.top<pane.bottom];
    }),[String(i),col,value,at,at,true]);
  };
  for(const large of [false,true]){
    const prefix=large?'':'Memo.\n\n'.repeat(4100);
    const exact=async(expected=table)=>assert.ok(await p.evaluate(({large,text,edited})=>
      (large?(pageEdits.get(39)?.text??tail):serialized())===text&&dirty===edited&&
      (!large||pageEdits.size===Number(edited)),{large,text:prefix+expected,edited:expected!==table}));
    if(large){
      await cold(table);await k.press('Meta+End');
      await p.waitForFunction(()=>indexReply&&!flow.reading);await p.evaluate(()=>indexReply());
    }else{
      await p.evaluate(text=>loadFile({name:'Rows.md',text}),prefix+table);await k.press('Meta+End');
    }
    await expect(619,2,'$x^2$',5);
    await k.press('ArrowRight');await expect(619,2,'$x^2$',5);await exact();
    const first=await p.evaluate(()=>{
      const tr=active.node.querySelector('tbody tr');
      if(!active.block.gridPart.repeated)throw Error('Expected a repeated table heading');
      const n=Number(tr.cells[0].textContent);
      streamTable.open(active.block,tr.cells[0],{direction:1});
      return n;
    });
    assert.ok(first>1);await expect(first,0,String(first),0);
    await k.press('ArrowLeft');await expect(first-1,2,'$x^2$',5);
    await k.press('ArrowRight');await expect(first,0,String(first),0);
    await k.press('ArrowLeft');await expect(first-1,2,'$x^2$',5);await exact();
    await k.insertText('次');
    const changed=table.replace(row(first-1),row(first-1,undefined,'$x^2$次'));
    await exact(changed);
    await k.press('ArrowRight');await expect(first,0,String(first),0);await exact(changed);
    await k.press('Meta+z');await expect(first-1,2,'$x^2$',5);await exact();
    await k.press('ArrowRight');await expect(first,0,String(first),0);
    await cell.evaluate(el=>el.setSelectionRange(0,el.value.length));
    await k.press('ArrowRight');await expect(first,0,String(first),String(first).length);
    await k.press('ArrowRight');await expect(first,1,'月🌙|光',0);
    await k.insertText('雨|');await exact(table.replace(row(first),row(first,'雨\\|月🌙\\|光')));
    await k.press('Meta+z');await expect(first,1,'月🌙|光',0);await exact();
    await k.press('ArrowLeft');await expect(first,0,String(first),String(first).length);
  }
},{width:760,height:540});
console.log('Mac horizontal arrows skip synthetic headers and return across edited fragment seams without appending rows');
