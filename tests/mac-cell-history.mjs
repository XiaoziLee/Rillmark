import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {coldEdge} from './helpers/mac-cold-edge.mjs';
import {startPreedit} from './helpers/preedit.mjs';

await test(async(p,k,f,q)=>{
  const open=await coldEdge(p,q);
  const cell=q('#paper .grid-editor input:focus');
  const expect=async(value,offset,end=offset,dir)=>{
    await p.waitForFunction(()=>!flow.reading&&!pageBusy&&
      (!paper.hasAttribute('data-context-pending')||active?.contextChecked));
    const item=await p.evaluate(()=>{
      const f=document.activeElement;
      return [f.matches('.grid-editor input'),f.dataset.col,f.value?.slice(-12),f.selectionStart,f.selectionEnd,
        f.selectionDirection,active?.block.kind];
    });
    assert.deepEqual(item.slice(0,5),[true,'1',value,offset,end],JSON.stringify(item));
    if(dir)assert.equal(item[5],dir);
  };
  const menu=command=>p.evaluate(command=>rillNative({type:'menu',command}),command);
  for(const [i,kind] of ['regular','dense','grid','fragment'].entries()){
    const table='| ID | Value |\n| --- | --- |\n'+'| 重复 | 月🌙\\|光 |\n'.repeat(i===3?610:3)+'| 重复 | 月🌙\\|光 |';
    const text='### 试写\n\n'+'正文\n\n'.repeat(i===1?5100:2)+table;
    if(i<2)await p.evaluate(text=>rillNative({type:'opened',documentId:1,name:'试.md',text}),text);
    else await open(text,i);
    await k.press('Meta+End');
    if(i>=2){
      await p.waitForFunction(()=>indexReply&&!flow.reading);
      await p.evaluate(()=>indexReply());
    }
    const check=async expected=>{
      const full=await p.evaluate(()=>state.large?pageEdits.get(39)?.text:serialized());
      assert.ok((full??text)===expected,kind+' changed the wrong cell or altered spacing');
      assert.equal(await p.evaluate(()=>dirty),expected!==text);
    };
    const withTail=s=>text.slice(0,-2)+s+' |';
    await expect('月🌙|光',5);
    await k.insertText('新');
    await k.press('Backspace');await check(text);
    await k.press('Meta+z');await expect('月🌙|光新',6);await check(withTail('新'));
    await k.press('Meta+Shift+z');await expect('月🌙|光',5);await check(text);
    await menu('undo');await expect('月🌙|光新',6);
    await menu('redo');await expect('月🌙|光',5);
    await menu('undo');await expect('月🌙|光新',6);
    await k.insertText('春');await check(withTail('新春'));
    await cell.evaluate(el=>el.setSelectionRange(1,4,'backward'));
    const {compose,commit}=await startPreedit(p);
    await compose('ming');await commit('明');
    await expect('月明光新春',2);
    await check(text.slice(0,text.lastIndexOf('🌙'))+'明光新春 |');
    await k.press('Meta+z');
    await expect('月🌙|光新春',1,4,'backward');
    await check(withTail('新春'));
    await k.insertText('|');
    await expect('月|光新春',2);
    assert.ok(await p.evaluate(()=>state.text.endsWith('| 重复 | 月\\|光新春 |')));
    if(i<2)continue;
    // Editing the first page invalidates the distant prefix index.
    // Delay it again during a second undo at the opposite end.
    await k.press('Meta+Home');
    await p.waitForFunction(()=>!flow.reading&&state.text.startsWith('Start.'));
    await k.insertText('前');await k.press('Meta+z');
    await p.waitForFunction(()=>!flow.reading&&state.text.startsWith('Start.'));
    await p.evaluate(()=>window.indexReply=null);
    await k.press('Meta+z');
    await p.waitForFunction(()=>indexReply&&!flow.reading&&!!active?.field);
    await p.evaluate(()=>indexReply());
    await expect('月🌙|光新春',1,4,'backward');
    await k.insertText('明');
    assert.ok(await p.evaluate(()=>state.text.endsWith('| 重复 | 月明光新春 |')));
  }
},{width:815,height:546});
console.log('Mac undo and redo return to the actual table cell and decoded Unicode range for continued input');
