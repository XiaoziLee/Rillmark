import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {startPreedit} from './helpers/preedit.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:raw=>sent.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(()=>{
    const native=call;
    window.calls=[];
    call=req=>{
      const out=native(req);
      if(req.op==='rebaseInline')calls.push(out?'shift':'miss');
      if(req.op==='mathRuns'&&!req.math.scan)calls.push('render');
      return out;
    };
  });
  let id=100;
  const open=async(raw,at=0)=>{
    const page=raw.padEnd(raw.length+65536-Buffer.byteLength(raw),'z');
    assert.equal(Buffer.byteLength(page),65536);
    await p.evaluate(({text,at,id})=>{
      rillNative({type:'opened',name:'Water.md',documentId:id,large:true,page:0,
        offset:0,next:PAGE,size:1600*PAGE,text});
      draw(at);
      window.field=active.field;
      window.atoms=[...active.node.querySelectorAll('.inline-sheet math')];
      calls.length=0;
    },{text:page,id:id++,at});
    return page;
  };
  const reset=()=>p.evaluate(()=>calls.splice(0));
  const selection=()=>f.evaluate(el=>[el.selectionStart,el.value.slice(el.selectionStart,el.selectionEnd)]);
  const tex=String.raw`\frac{1}{\sqrt{x+1}}`;
  for(const [left,right] of [['$','$'],['\\(','\\)']]){
    const piece='首段 '+left+tex+right+' 与中文输入响应。👩🏽‍💻 ';
    const body=piece.repeat(600),raw=await open('\ufeff'+body+'\r\n\r\n尾声\r明天\n');
    const retained=()=>p.evaluate(()=>active.field===field&&atoms.length===16&&
      atoms.every((m,i)=>m===active.node.querySelectorAll('.inline-sheet math')[i]));
    assert.ok(await retained());
    assert.ok(await p.evaluate(()=>active.inlineCache.source.batch.length>1));
    await k.insertText('🌙');await k.type('Tide');
    const ime=await startPreedit(p);
    await ime.compose('chao');
    assert.ok(await p.evaluate(()=>!state.text.includes('chao')));
    await ime.commit('潮');
    const prefix='🌙Tide潮';
    const updated='\ufeff'+prefix+raw.slice(1);
    const events=await reset();
    assert.ok(events.length>=6&&events.every(x=>x==='shift'),JSON.stringify(events));
    assert.ok(await retained());
    assert.ok(await p.evaluate(expected=>pageEdits.get(0)?.text===expected,updated));
    const n=5,at=prefix.length+n*piece.length+piece.indexOf(tex);
    await q('.inline-sheet mfrac').nth(n).click();
    assert.deepEqual(await selection(),[at,tex]);
    await reset();
    const changed=String.raw`\frac{1}{t^3}`;
    await k.insertText(changed);
    assert.equal(await q('.inline-preview mfrac msup').textContent(),'t3');
    assert.ok((await reset()).includes('render'));
    const replace=value=>updated.slice(0,at+1)+value+updated.slice(at+1+tex.length);
    assert.ok(await p.evaluate(expected=>pageEdits.get(0)?.text===expected,replace(changed)));
    await k.press('Meta+z');
    await p.waitForFunction(expected=>pageEdits.get(0)?.text===expected,updated);
    assert.deepEqual(await selection(),[at,tex]);
    await k.press('Meta+Shift+z');
    await p.waitForFunction(expected=>pageEdits.get(0)?.text===expected,replace(changed));
    await k.press('Meta+s');
    assert.ok(await p.evaluate(([original,text])=>{
      const patches=sent.filter(m=>m.op==='savePages').at(-1)?.patches;
      return patches?.length===1&&patches[0].original===original&&patches[0].text===text;
    },[raw,replace(changed)]));
    await p.evaluate(()=>rillNative({type:'cancelled'}));

    await open(body);
    const prior=await f.inputValue();
    await f.fill(prior.replace(left+tex+right,'literal'));
    assert.equal(await q('.inline-sheet math').count(),15);
    assert.ok((await reset()).includes('render'));
  }

  // A definition in a different run supplies the first visible fraction.
  // Never treat the cached body as an independent equation.
  const lead='$$\\newcommand{\\slope}[1]{\\frac{1}{#1}}$$\n\n';
  const unit='Read $\\slope{x}$ now. ';
  await open(lead+unit.repeat(2200),lead.length);
  assert.ok(await q('.inline-sheet mfrac').count()>0);
  await k.type('A');
  assert.ok((await reset()).includes('render'));
  assert.equal(await q('.inline-sheet mfrac').first().textContent(),'1x');
  await open(lead.replace('{1}','{2}')+unit.repeat(2200),lead.length);
  assert.equal(await q('.inline-sheet mfrac').first().textContent(),'2x');
});
console.log('Mac multi-run TeX shifts only verified prose edits and preserves IME, repeated clicks, macros and saved page bytes');
