import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {coldEdge} from './helpers/mac-cold-edge.mjs';

await test(async(p,k,f,q)=>{
  const cold=await coldEdge(p,q);
  const source='| Heading | Velocity |\r\n| --- | --- |\r\n'+'| Same | 月🌙\\|光 |\r\n'.repeat(619)+'| Last | 月🌙\\|光 |';
  const cell=q('.table-fragment input:focus');
  let id=0;
  for(const large of [false,true]){
    const prefix=large?'':'\ufeff'+'正文。\r\n\r\n'.repeat(4100);
    const open=async tail=>{
      const text=prefix+'> Before\r\n\r\n'+source+tail;
      if(large){
        await cold(text,++id);await k.press('Meta+End');
        await p.waitForFunction(()=>indexReply&&!flow.reading);
        await p.evaluate(()=>indexReply());
        await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending'));
      }else{
        await p.evaluate(text=>loadFile({name:'Velocity.md',text}),text);
        await k.press('Meta+End');
      }
      return async(expected=text)=>assert.ok(await p.evaluate(({large,expected,changed})=>
        (large?(pageEdits.get(39)?.text??tail):serialized())===expected&&dirty===changed,
        {large,expected,changed:expected!==text}));
    };
    for(const eol of ['','\r\n']){
      const exact=await open(eol);
      await cell.evaluate(el=>el.setSelectionRange(1,4,'backward'));
      const leave=async()=>{
        await k.press('ArrowDown');
        assert.deepEqual(await f.evaluate(el=>[el.value,document.activeElement===el]),['',true]);
        assert.equal(await q('#paper td').getByText('Last',{exact:true}).count(),1);
        await exact();
      };
      const restored=async()=>{
        await cell.waitFor();
        assert.deepEqual(await cell.evaluate(el=>[el.closest('tr').cells[0].textContent,el.value,
          el.selectionStart,el.selectionEnd,el.selectionDirection]),['Last','月🌙|光',1,4,'backward']);
        await exact();
      };
      for(const key of ['ArrowUp','Backspace']){
        await leave();await k.press(key);await restored();
      }
      await leave();await k.insertText('星河🌙');
      const after=prefix+'> Before\r\n\r\n'+source+'\r\n\r\n星河🌙';
      await exact(after+eol);
      await k.press('Meta+z');await restored();
      await k.press('Meta+Shift+z');
      await p.waitForFunction(()=>active?.field?.value==='星河🌙');
      await k.insertText('末');await exact(after+'末'+eol);
    }
    for(const suffix of ['','### After']){
      const exact=await open('\r\n\r\n'+suffix);
      await q('#paper td').last().click();await k.press('ArrowDown');
      assert.deepEqual(await f.evaluate(el=>[el.value,el.selectionStart]),[suffix,suffix?4:0]);
      await exact();
      await p.evaluate(()=>{
        const at=state.text.indexOf('| Heading |');
        draw(at+2,at+2,{fragmentRow:at,col:0});
      });
      assert.equal(await cell.inputValue(),'Heading');
      await k.press('ArrowUp');
      assert.deepEqual(await f.evaluate(el=>[el.value,el.selectionStart]),['> Before',8]);
      await exact();
    }
  }
},{width:780,height:510});
console.log('Mac split table arrows reach neighboring prose and retain the exact last cell on cancel, undo and redo');
