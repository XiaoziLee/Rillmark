import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {coldEdge} from './helpers/mac-cold-edge.mjs';

await test(async(p,k,f,q)=>{
  const cold=await coldEdge(p,q);
  const first='| Day | Speed |\r\n| --- | ---: |\n';
  const line=i=>'| '+i+' | 雨🌙\\|风 |';
  const focused=q('#paper .grid-editor input:focus');
  const expect=async(i,selected=true)=>{
    await p.waitForFunction(()=>!flow.reading&&!pageBusy&&document.activeElement.matches('.grid-editor input'));
    assert.deepEqual(await focused.evaluate(el=>[el.closest('tr').cells[0].textContent,
      +el.dataset.col,el.value,el.selectionStart,el.selectionEnd]),[String(i),1,'雨🌙|风',selected?0:5,5]);
  };
  for(const count of [2,620])for(const mode of ['short','dense','paged']){
    if(count===620&&mode==='short')continue;
    const large=mode==='paged',prefix=mode==='dense'?'\ufeff'+'Memo.\n\n'.repeat(4100):'';
    const raw=prefix+first+Array.from({length:count},(_,i)=>line(i)).join('\r\n');
    const open=async text=>{
      if(large){
        await cold(text,count);await k.press('Meta+End');
        await p.waitForFunction(()=>indexReply&&!flow.reading);await p.evaluate(()=>indexReply());
        await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending')||active?.contextChecked);
      }else{
        await p.evaluate(text=>loadFile({name:'Weather.md',text}),text);await k.press('Meta+End');
      }
    };
    const exact=async(text,modified=false)=>assert.ok(await p.evaluate(({large,text,modified})=>
      (large?(pageEdits.get(39)?.text??tail):serialized())===text&&dirty===modified,
      {large,text,modified}),mode+' / '+count);
    const doc=raw+'\r\n';
    await open(doc);await expect(count-1,false);
    assert.ok(await focused.evaluate(el=>{
      const key=()=>new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true});
      el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
      const result=el.dispatchEvent(key());
      el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));
      const cancelled=key();cancelled.preventDefault();el.dispatchEvent(cancelled);
      return result&&el===document.activeElement;
    }));
    await k.press('ArrowUp');await expect(count-2,false);
    await focused.evaluate(el=>el.setSelectionRange(1,3,'backward'));
    await k.press('Enter');await expect(count-1);await exact(doc);
    await k.insertText('晴|天');
    await exact(raw.slice(0,-line(count-1).length)+line(count-1).replace('雨🌙\\|风','晴\\|天')+'\r\n',true);
    await k.press('Meta+z');await expect(count-1);await exact(doc);
    await k.press('Enter');
    assert.equal(await q('.grid-editor input:focus').count(),0);
    assert.deepEqual(await f.evaluate(el=>[el.value,el.selectionStart,document.activeElement===el]),['',0,true]);
    await exact(doc);await k.press('ArrowUp');await expect(count-1);
    await k.press('Enter');await k.insertText('之后');
    const eol=mode==='dense'?'\n':'\r\n';
    await exact(raw+eol+eol+'之后\r\n',true);
    await k.press('Meta+z');await expect(count-1);await exact(doc);
    if(count===620){
      const n=await focused.evaluate(el=>{
        const tr=el.closest('table').tBodies[0].rows[0];
        streamTable.open(active.block,tr.cells[1]);
        return Number(tr.cells[0].textContent);
      });
      assert.ok(n>1);
      await k.press('ArrowUp');await expect(n-1,false);
      await k.press('Enter');await expect(n);await exact(doc);
      await k.press('Delete');
      await exact(doc.replace(line(n),line(n).replace('雨🌙\\|风','')),true);
      await k.press('Meta+z');await expect(n);await exact(doc);
    }
    const post=raw+'\n\n### After';
    await open(post);
    await q('tbody tr').last().locator('td').first().click();
    await k.press('Enter');
    assert.deepEqual(await f.evaluate(el=>[el.value,el.selectionStart]),['### After',4]);
    await exact(post);
    await k.insertText('新');await exact(post.replace('After','新After'),true);
    await k.press('Meta+z');await exact(post);
  }
  await p.evaluate(text=>loadFile({name:'One.md',text}),first+line(0));
  await k.press('Meta+Home');await k.press('Tab');await k.press('Enter');await expect(0);
  await k.press('Tab');
  assert.equal(await q('.grid-editor tbody tr').count(),2);
  await k.press('Meta+z');
  assert.equal(await p.evaluate(()=>serialized()),first+line(0));
},{width:812,height:532});
console.log('Mac Return selects below, skips repeated headers and exits through the last row without dirtying the table');
