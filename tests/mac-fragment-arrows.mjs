import {test} from './browser.mjs';
import {coldEdge} from './helpers/mac-cold-edge.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const cold=await coldEdge(p,q);
  const line=(i,value='月🌙\\|光')=>'| '+i+' | '+value+' |';
  const source='| Heading | Velocity |\n| --- | --- |\n'+Array.from({length:620},(_,i)=>line(i)).join('\n');
  const cell=q('#paper .table-fragment input:focus');
  const expect=async(row,at,value='月🌙|光')=>{
    await p.waitForFunction(()=>!pageBusy&&!flow.reading&&active?.fragmentCell?.input===document.activeElement);
    const actual=await cell.evaluate(el=>{
      const box=el.getBoundingClientRect(),view=scrollPane.getBoundingClientRect();
      return [el.closest('tr').cells[0].textContent,+el.dataset.col,el.value,
        el.selectionStart,el.selectionEnd,box.top<view.bottom&&box.bottom>view.top];
    });
    assert.deepEqual(actual,[String(row),1,value,at,at,true]);
  };
  for(const large of [false,true]){
    const prefix=large?'':'正文。\n\n'.repeat(4100);
    const verify=async(expected=source)=>{
      const ok=await p.evaluate(({large,text,changed})=>
        (large?(pageEdits.get(39)?.text??tail):serialized())===text&&dirty===changed&&
        (!large||pageEdits.size===Number(changed)),{large,text:prefix+expected,changed:expected!==source});
      assert.ok(ok,'only the chosen physical row should change');
    };
    if(large){
      await cold(source);await k.press('Meta+End');
      await p.waitForFunction(()=>indexReply&&!flow.reading);await p.evaluate(()=>indexReply());
    }else{
      await p.evaluate(text=>loadFile({name:'Sky.md',text}),prefix+source);await k.press('Meta+End');
    }
    await expect(619,5);
    const count=+await cell.getAttribute('data-row');
    const first=620-count;
    assert.ok(first>0&&count>0);
    // Open the first real data row in the last fragment, under a repeated header.
    await p.evaluate(()=>{
      const cell=active.node.querySelector('tbody tr').cells[1];
      streamTable.open(active.block,cell);
    });
    await expect(first,5);
    assert.ok(await p.evaluate(()=>active.block.gridPart.repeated));
    await cell.evaluate(el=>el.setSelectionRange(1,4,'backward'));
    await k.press('ArrowUp');await expect(first-1,5);
    await k.press('ArrowUp');await expect(first-2,5);
    await k.press('ArrowDown');await expect(first-1,0);
    await k.press('ArrowDown');await expect(first,0);
    await verify();
    await k.insertText('初');
    await verify(source.replace(line(first),line(first,'初月🌙\\|光')));
    await k.press('Meta+z');await expect(first,0);await verify();
    await k.press('ArrowUp');await expect(first-1,5);
    await k.insertText('末');
    await verify(source.replace(line(first-1),line(first-1,'月🌙\\|光末')));
    await k.press('Meta+z');await expect(first-1,5);await verify();
    await cell.evaluate(el=>{
      el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
      el.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));
      el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));
    });
    await expect(first-1,5);await verify();
  }
},{width:768,height:510});
console.log('Mac arrows follow physical rows through repeated headers and preserve escaped pipes, graphemes and undo');
