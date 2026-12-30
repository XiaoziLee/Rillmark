import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.outbox=[];
    window.ipc={postMessage:raw=>{
      const msg=JSON.parse(raw);
      if(msg.op==='save')outbox.push(msg.text);
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const ratio='\\frac{n!}{k!(n-k)!}',replacement='\\frac{9.81}{2.00}';
  const line='> 🌙 **Moon** $'+ratio+'$';
  const rows=Array.from({length:142},(_,i)=>line+(i===141?'':i%2?'\r\n>\n':'\n>\r\n'));
  const raw='\ufeff'+rows.join('');
  const exact=async(text,changed)=>assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,changed]);
  for(const i of [23,24,72,141]){
    await p.evaluate(({text,i})=>{
      state.inline=true;
      rillNative({type:'opened',name:'Moon.md',documentId:880+i,text});
    },{text:raw,i});
    const offset=i*(line.length+3)+line.indexOf(ratio);
    const math=q('#paper blockquote math');
    assert.equal(await math.count(),rows.length);
    await math.nth(i).locator('mo[form="postfix"]').first().click();
    assert.deepEqual(await f.evaluate(e=>[active.start+e.selectionStart,e.value.slice(e.selectionStart,e.selectionEnd)]),
      [offset,ratio]);
    await k.insertText(replacement);
    const next='\ufeff'+rows.map((r,j)=>j===i?r.replace(ratio,replacement):r).join('');
    await exact(next,true);
    await k.press('Meta+s');
    assert.equal(await p.evaluate(()=>outbox.at(-1)),next);
    await p.evaluate(()=>rillNative({type:'saved',name:'Moon.md'}));
    await k.press('Escape');await exact(next,false);
    assert.equal(await math.nth(i).locator('mn').last().textContent(),'2.00');
    assert.equal(await q('#paper blockquote math mo[form="postfix"]').count(),(rows.length-1)*3);
    await k.press('Meta+z');await exact(raw,true);
    await k.press('Meta+Shift+z');await exact(next,false);
    await k.press('Escape');
  }
},{width:820,height:750});
console.log('A clicked factorial in a repeated quote updates only its own TeX and preserves every original line ending');
