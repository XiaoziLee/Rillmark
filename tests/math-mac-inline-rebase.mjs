import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(()=>{
    const original=call;
    window.count={};
    call=req=>{
      const out=original(req);
      if(req.op==='rebaseInline')count[out?'hit':'miss']++;
      if(req.op==='mathRuns'&&req.math?.locate)count.render++;
      return out;
    };
  });
  const reset=()=>p.evaluate(()=>{window.count={hit:0,miss:0,render:0}});
  const stats=()=>p.evaluate(()=>count);
  const expr='\\frac{a}{b}',term='$'+expr+'$';
  for(const [prefix,large] of [['### ',false],['> ',false],['> ',true]]){
    const line=prefix+'Wind '+term+' and '+term+' end';
    const first=prefix.length+4;
    await p.evaluate(async({line,first,large})=>{
      if(large){
        loadFile({name:'Empty.md',text:''});
        await webOpen(new File([line,'\n\n','Long memo\n\n'.repeat(210000)],'Wind.md'));
      }
      else loadFile({name:'Wind.md',text:'\ufeff'+line+'\r\n\r\nEnd.\n'});
      draw(first);
    },{line,first,large});
    assert.equal(await p.evaluate(()=>!!state.large),large);
    const fractions=q('.inline-sheet mfrac');
    assert.equal(await fractions.count(),2);
    await reset();await k.insertText('🌊');await k.type('ward');
    const updated=line.replace('Wind','Wind🌊ward');
    assert.equal(await f.inputValue(),updated);
    const calls=await stats();
    assert.ok(calls.hit>=5,JSON.stringify(calls));assert.equal(calls.render,0);
    await fractions.nth(1).locator('mi').last().click();
    const selection=()=>f.evaluate(el=>[el.selectionStart,el.value.slice(el.selectionStart,el.selectionEnd)]);
    assert.deepEqual(await selection(),[updated.lastIndexOf(expr),expr]);
    await reset();await k.insertText('t^2');
    assert.equal(await q('.inline-preview msup').count(),1);
    assert.ok((await stats()).render>0);
    const replaced=updated.replace('and '+term,'and $t^2$');
    assert.equal(await f.inputValue(),replaced);
    await k.press('Meta+z');
    assert.deepEqual(await selection(),[updated.lastIndexOf(expr),expr]);
    await k.press('Meta+Shift+z');
    assert.equal(await f.inputValue(),replaced);
    if(!large){
      await k.press('Meta+s');
      assert.equal(await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1).text),'\ufeff'+replaced+'\r\n\r\nEnd.\n');
    }
  }
  const open=(text,at=0)=>p.evaluate(({text,at})=>{loadFile({name:'Air.md',text});draw(at)},{text,at});
  await open('a $x$ end');await reset();
  await f.fill('a $x$2 end');
  assert.equal(await q('.inline-sheet math').count(),0);
  assert.ok((await stats()).miss>0);
  await open('a $x$ end');await reset();
  await p.evaluate(()=>{syntaxFeatures.physics=!syntaxFeatures.physics});
  await k.type('a');
  assert.ok((await stats()).render>0);assert.equal((await stats()).hit,0);
  const intro='$$\\newcommand{\\sq}[1]{#1^2}$$\n\n';
  await open(intro+'Air $\\sq{y}$ end',intro.length);
  await reset();await k.type('Sea ');
  assert.equal(await q('.inline-sheet msup').count(),1);
  assert.equal((await stats()).hit,0);
  assert.ok((await stats()).render>0);
});
console.log('Mac rebases independent TeX in short and paged prose, retaining source, history and external definitions');
