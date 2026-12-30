import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// Each row has the same formula and the same task label. A change to a
// neighbouring row can look identical on screen, so compare the full file.
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;
    window.ipc={postMessage:msg=>{
      const request=JSON.parse(msg);
      if(request.op==='save')window.savedText=request.text;
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const ratio='\\frac{\\langle x,y\\rangle}{\\lceil z\\rceil}';
  const line='1. [ ] **Wave** 🌊 $'+ratio+'$';
  const raw=Array(143).fill(line).join('\n');
  await p.evaluate(text=>{
    state.inline=true;
    rillNative({type:'opened',name:'Pairs.md',documentId:391,text});
  },raw);
  const exact=async text=>assert.equal(await p.evaluate(()=>serialized()),text);
  for(const i of [63,64,128]){
    const offset=i*(line.length+1)+line.indexOf(ratio);
    const item=q('#paper ol li').nth(i);
    await item.locator('math .rm-frac-angle').click();
    const selected=await f.evaluate(el=>[active.start+el.selectionStart,el.value.slice(el.selectionStart,el.selectionEnd)]);
    assert.deepEqual(selected,[offset,ratio]);
    const replacement='\\frac{\\lfloor x\\rfloor}{2}';
    await k.insertText(replacement);
    const next=raw.slice(0,offset)+replacement+raw.slice(offset+ratio.length);
    await exact(next);
    await k.press('Escape');
    assert.equal(await item.locator('.rm-frac-floor').count(),1);
    assert.equal(await q('#paper .rm-frac-ceiling').count(),142);
    await item.locator('input[type=checkbox]').click();
    const checked=next.slice(0,i*(line.length+1))+next.slice(i*(line.length+1)).replace('[ ]','[x]');
    await exact(checked);
    await k.press('Meta+s');assert.equal(await p.evaluate(()=>savedText),checked);
    await p.evaluate(()=>rillNative({type:'saved',name:'Pairs.md'}));
    await k.press('Meta+z');await exact(next);
    await k.press('Meta+z');await exact(raw);
    await k.press('Escape');
    assert.equal(await q('#paper .rm-frac-angle').count(),143);
  }
},{width:845,height:750});
console.log('Identical equations and task labels retain their own positions through click, replacement, save and undo');
