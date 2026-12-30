import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {coldEdge} from './helpers/mac-cold-edge.mjs';

await test(async(p,k,f,q)=>{
  const cold=await coldEdge(p,q);
  const cell=q('#paper .grid-editor [data-col]:focus');
  const range=(a,b=a)=>cell.evaluate((el,[a,b])=>el.setSelectionRange(a,b,'backward'),[a,b]);
  const view=async(value,a,b=a)=>{
    await p.waitForFunction(()=>!flow.reading&&!pageBusy&&document.activeElement.matches('.grid-editor [data-col]'));
    assert.deepEqual(await cell.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd,+el.dataset.col]),[value,a,b,1]);
  };
  for(const mode of ['short','dense','fragment','paged']){
    const large=mode==='paged',split=large||mode==='fragment';
    const head=(large?'':'\ufeff')+(mode==='dense'||mode==='fragment'?'Memo.\n\n'.repeat(4100):'')+
      '| Day | Speed |\r\n| --- | ---: |\n'+(split?'| 0 | unchanged |\r\n'.repeat(620):'')+'| 1 | ';
    const doc=value=>head+value+' |\r\n';
    const check=async value=>assert.ok(await p.evaluate(({large,text})=>
      (large?(pageEdits.get(39)?.text??tail):serialized())===text,{large,text:doc(value)}),mode+' / '+value);
    if(large){
      await cold(doc('pqr'),620);await k.press('Meta+End');
      await p.waitForFunction(()=>indexReply&&!flow.reading);await p.evaluate(()=>indexReply());
      await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending')||active?.contextChecked);
    }else{
      await p.evaluate(text=>loadFile({name:'Weather.md',text}),doc('pqr'));await k.press('Meta+End');
    }
    await view('pqr',3);await range(2);
    await cell.evaluate(el=>{
      const event=()=>new KeyboardEvent('keydown',{key:'Enter',shiftKey:true,bubbles:true,cancelable:true});
      el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
      el.dispatchEvent(event());el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));
      const stopped=event();stopped.preventDefault();el.dispatchEvent(stopped);
    });
    await check('pqr');
    await k.press('Shift+Enter');await view('pq\nr',3);await check('pq<br />r');
    await k.press('Meta+z');await view('pqr',2);await check('pqr');
    await k.press('Meta+Shift+z');await view('pq\nr',3);await check('pq<br />r');
    await k.insertText('8');await view('pq\n8r',4);await check('pq<br />8r');
    await k.press('Shift+Enter');await view('pq\n8\nr',5);await check('pq<br />8<br />r');
    await range(1,5);await k.press('Shift+Enter');await view('p\nr',2);await check('p<br />r');
    await k.press('Meta+z');await view('pq\n8\nr',1,5);await check('pq<br />8<br />r');
    assert.equal(await cell.evaluate(el=>el.selectionDirection),'backward');
    await range(3);await k.press('Backspace');await view('pq8\nr',2);await check('pq8<br />r');
    await k.press('Meta+z');await view('pq\n8\nr',3);
    await k.press('Shift+Tab');await k.press('Tab');await view('pq\n8\nr',0,6);
    await k.insertText('左🌙|右');await check('左🌙\\|右');await view('左🌙|右',5);
    await range(1,3);await k.press('Shift+Enter');await view('左\n|右',2);await check('左<br />\\|右');
    await k.press('Meta+z');await view('左🌙|右',1,3);await check('左🌙\\|右');
    await k.press('Meta+Shift+z');await view('左\n|右',2);
    await k.press('Enter');await check('左<br />\\|右');
    assert.equal(await cell.count(),0);
    assert.equal(await q('#paper tbody tr').last().locator('br').count(),1);
  }
  const open=async raw=>{
    await p.evaluate(text=>loadFile({name:'Literal.md',text}),'| a | b |\n| --- | --- |\n| x | '+raw+' |');
    await k.press('Meta+End');
  };
  await open('');await k.press('Shift+Enter');await view('\n',1);
  await k.press('Shift+Enter');await view('\n\n',2);
  await k.press('Backspace');await view('\n',1);
  await k.press('Backspace');await view('',0);
  await open('\x60ab\x60');await range(2);await k.press('Shift+Enter');await view('\x60a<br />b\x60',8);
  await k.press('Meta+z');await view('\x60ab\x60',2);
});
console.log('Mac Shift-Return keeps the cell, inserts one Markdown break, and restores the chosen range on undo');
