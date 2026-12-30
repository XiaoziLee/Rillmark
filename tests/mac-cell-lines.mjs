import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {coldEdge} from './helpers/mac-cold-edge.mjs';

await test(async(p,k,f,q)=>{
  const cold=await coldEdge(p,q);
  const cell=q('#paper .grid-editor :focus[data-col]');
  const range=(a,b=a)=>cell.evaluate((el,[a,b])=>el.setSelectionRange(a,b),[a,b]);
  const view=async(value,start=value.length,end=start)=>{
    await p.waitForFunction(()=>!flow.reading&&!pageBusy&&document.activeElement.matches('.grid-editor [data-col]'));
    assert.deepEqual(await cell.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd]),[value,start,end]);
  };
  const before='雨🌙\\|风<Br/>早<BR />晚',visible='雨🌙|风\n早\n晚';
  for(const mode of ['ordinary','dense','fragment','paged']){
    const large=mode==='paged',split=large||mode==='fragment';
    const prefix=(large?'':'\ufeff')+(mode==='dense'||mode==='fragment'?'Memo.\n\n'.repeat(4100):'')+
      '| Day | Speed |\r\n| --- | ---: |\n'+(split?'| 0 | repeat |\r\n'.repeat(600):'')+'| 1 | ';
    const doc=value=>prefix+value+' |\r\n';
    const check=async value=>assert.ok(await p.evaluate(({large,text})=>
      (large?(pageEdits.get(39)?.text??tail):serialized())===text,{large,text:doc(value)}),mode+' / '+value);
    if(large){
      await cold(doc(before),602);await k.press('Meta+End');
      await p.waitForFunction(()=>indexReply&&!flow.reading);await p.evaluate(()=>indexReply());
      await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending')||active?.contextChecked);
    }else{
      await p.evaluate(text=>loadFile({name:'Weather.md',text}),doc(before));await k.press('Meta+End');
    }
    await view(visible);
    assert.equal(await cell.evaluate(el=>!!el.closest('.table-fragment')),split);
    const lines=await cell.evaluate(el=>{
      const s=getComputedStyle(el);
      return (el.clientHeight-parseFloat(s.paddingTop)-parseFloat(s.paddingBottom))/parseFloat(s.lineHeight);
    });
    assert.ok(lines>2.9&&lines<3.2,mode+' expected three visible lines, got '+lines);
    await k.press('ArrowUp');
    assert.equal(await cell.evaluate(el=>el.value.slice(0,el.selectionStart).split('\n').length),2);
    await range(6);await k.press('Backspace');
    await view('雨🌙|风早\n晚',5);await check('雨🌙\\|风早<BR />晚');
    await k.press('Meta+z');await view(visible,6);await check(before);
    await range(1,7);await k.insertText('雪|山');await view('雨雪|山\n晚',4);await check('雨雪\\|山<BR />晚');
    await k.press('Meta+z');await view(visible,1,7);await check(before);
    await range(8);await k.insertText('夜');await check(before.replace('晚','夜晚'));
    await k.press('Shift+Tab');await view('1',0,1);
    await k.press('Tab');await view('雨🌙|风\n早\n夜晚',0,10);
    await k.press('Meta+z');await view(visible,8);await check(before);
  }
  // Click the second of two equal labels. The invisible LF written by
  // the HTML renderer must not add a blank line or a second caret step.
  for(const neighbor of [false,true]){
    const raw='| a | b |\n| --- | --- |\n| x | **晴朗**<br />**晴朗** |';
    await p.evaluate(text=>loadFile({name:'Click.md',text}),raw);
    if(neighbor)await q('#paper td').first().click();
    const [x,y]=await q('#paper td strong').last().evaluate(el=>{
      const range=new Range();
      range.setStart(el.firstChild,1);range.setEnd(el.firstChild,2);
      const r=range.getBoundingClientRect();
      return [r.left+1,r.top+r.height/2];
    });
    await p.mouse.click(x,y);await view('**晴朗**\n**晴朗**',10);
    await k.insertText('天');
    assert.equal(await p.evaluate(()=>serialized()),raw.replace('/>**晴','/>**晴天'));
  }
  // Native Delete and Backspace can produce the same visible text. The
  // insertion point distinguishes which spelling has survived the edit.
  for(const [at,key,raw] of [[1,'Delete','A<BR />B'],[3,'Backspace','A<br>B']]){
    await p.evaluate(()=>loadFile({name:'Two.md',text:'| a | b |\n| --- | --- |\n| x | A<br><BR />B |'}));
    await k.press('Meta+End');await view('A\n\nB');await range(at);await k.press(key);
    await view('A\nB',at===1?1:2);
    assert.equal(await p.evaluate(()=>serialized().split('|').at(-2).trim()),raw);
    await k.press('Meta+z');await view('A\n\nB',at);
  }
});
console.log('Mac table fields edit visible lines while preserving break spelling, ranges, escapes and line endings');
