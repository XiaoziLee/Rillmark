import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.ipc={postMessage(){}};window.__rillMac=true});
  await p.reload();await q('body[data-ready]').waitFor();
  const text='~~~javascript\nconst morning = 12;\n~~~\n\nThe next line.';
  const bar=q('.fence-tools'),select=q('.fence-language'),lines=q('.fence-lines');
  const visible=()=>lines.evaluate(e=>getComputedStyle(e).opacity==='1');
  const next=async()=>(await q('.paragraph').boundingBox()).y;
  const aligned=()=>bar.evaluate(e=>{
    const x=e.querySelector('input')||e.querySelector('select');
    const gap=e.getBoundingClientRect().right-x.getBoundingClientRect().right;
    return gap>0&&gap<16&&e.scrollWidth<=e.clientWidth+1&&x.clientWidth>52;
  });
  for(const width of [850,380]){
    await p.setViewportSize({width,height:600});
    await p.evaluate(([text,documentId])=>rillNative({type:'opened',name:'Example.md',documentId,text}),[text,width]);
    await p.mouse.move(0,0);
    const y=await next();
    const fine=await p.evaluate(()=>matchMedia('(hover:hover) and (pointer:fine)').matches);
    assert.equal(await visible(),!fine);
    assert.ok(await aligned());
    await lines.hover();assert.ok(await visible());
    await p.mouse.move(0,0);await select.focus();assert.ok(await visible());
    assert.equal(await next(),y);
    await q('.syntax-keyword').click();
    assert.equal(await next(),y);
    await k.press('ArrowDown');
    assert.ok(await aligned());
    assert.equal(await next(),y);
    await k.press('Escape');
    assert.ok(await f.evaluate(e=>e===document.activeElement));
    await k.press('Escape');
    assert.equal(await next(),y);
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  }
});
console.log('The Mac language label, keyboard focus and pointer tools keep the next paragraph in place at wide and narrow widths');
