import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.ipc={postMessage(){}};window.__rillMac=true});
  await p.reload();await q('body[data-ready]').waitFor();
  const line='const sunrise = "'+'x'.repeat(125)+'";';
  const body=line+'\n\tconst mid = "🌊";\n\nconst end = 12;';
  const text='~~~javascript\n'+body+'\n~~~';
  const raw='\ufeff'+text.replaceAll('\n','\r\n')+'\n\nNext.\r';
  await p.evaluate(text=>rillNative({type:'opened',documentId:34,name:'Study.md',text}),raw);
  const numbers=q('.fence-lines'),layer=q('.mac-code-layer');
  const choose=async mode=>{
    await q('.fence-settings').click();await q('#code-wrap').selectOption(mode);
    await q('#code-options button[type=submit]').click();await q('#code-options').waitFor({state:'detached'});
  };
  const check=async(editing,wrap)=>{
    const result=await q('.code').evaluate(node=>{
      const field=node.querySelector('textarea'),view=node.querySelector('pre'),g=node.querySelector('.fence-gutter');
      const rect=el=>el.getBoundingClientRect(),step=parseFloat(getComputedStyle(view).lineHeight);
      const words=[...view.querySelectorAll('.syntax-keyword')];
      const number=row=>g.children.length?rect(g.children[row+Number(!!field)]).top:rect(g).top+step*(row+Number(!!field));
      const dy=words.map((w,i)=>rect(w).top-number([0,1,3][i]));
      return {tokens:words.length,body:view.textContent,edit:!!field,
        left:rect(g).right<=rect(view).left+1,scroll:view.scrollWidth>view.clientWidth+1,
        mismatch:Math.max(...dy)-Math.min(...dy),gap:Math.max(...dy.map(Math.abs)),
        sameWidth:!field||Math.abs(rect(field).width-rect(view).width)<1&&Math.abs(rect(field).left-rect(view).left)<1,
        bottom:rect(node.querySelector('.fence-tools')).top};
    });
    assert.equal(result.edit,editing);
    assert.equal(result.body,body+(editing?'':'\n'));
    assert.equal(result.tokens,3);
    assert.ok(result.left&&result.sameWidth&&result.gap<9&&result.mismatch<2,JSON.stringify(result));
    assert.equal(result.scroll,!wrap);
    return result.bottom;
  };
  await numbers.click();
  const before=await check(false,false);
  await q('pre .syntax-keyword').first().click();
  assert.ok(Math.abs(await check(true,false)-before)<2);
  const focus=()=>f.evaluate(e=>[e.selectionStart,e.selectionEnd,e.selectionDirection,e===document.activeElement]);
  const pos=text.indexOf('🌊');
  await f.evaluate((e,i)=>e.setSelectionRange(i,i+2,'backward'),pos);
  for(const x of [340,175,0]){
    await f.evaluate((e,x)=>e.scrollLeft=x,x);
    await p.waitForFunction(x=>active.field.scrollLeft===x&&paper.querySelector('.mac-code-layer')?.scrollLeft===x,x);
    await check(true,false);
  }
  await choose('wrap');await check(true,true);
  for(const width of [440,810,620]){
    await p.setViewportSize({width,height:880});await check(true,true);
  }
  await k.press('Meta+Shift+=');await check(true,true);
  await k.press('Meta+Shift+0');await check(true,true);
  assert.deepEqual(await focus(),[pos,pos+2,'backward',true]);
  await f.dispatchEvent('compositionstart');assert.ok(await layer.isHidden());
  await f.dispatchEvent('compositionend');await check(true,true);
  await k.insertText('潮');
  assert.equal(await layer.textContent(),body.replace('🌊','潮'));
  await k.press('Meta+z');await check(true,true);
  assert.deepEqual(await focus(),[pos,pos+2,'backward',true]);
  await k.press('Escape');const top=await check(false,true);
  await q('.syntax-keyword').last().click();
  assert.ok(Math.abs(await check(true,true)-top)<2);
  await choose('scroll');await check(true,false);
  await numbers.click();
  assert.ok(await f.evaluate(e=>e.scrollWidth>e.clientWidth));
  assert.equal(await layer.textContent(),body);
  await k.press('Meta+a');assert.equal(await f.evaluate(e=>e.value.slice(e.selectionStart,e.selectionEnd)),body);
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[raw,false]);
  await k.press('Meta+/');assert.equal(await f.inputValue(),text+'\n\nNext.\n');
  assert.equal(await layer.count(),0);
},{width:620,height:880});
console.log('Mac code keeps syntax, gutters, IME, selection and undo aligned in both wrapping modes and at different scales');
