import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from '../browser.mjs';
import {writeSample} from '../helpers/sample-png.mjs';

const text=await readFile('docs/mac-0.33.35/Off-course.md','utf8');
const ratio='\\frac{\\lVert w-v\\rVert_2}{\\lVert w\\rVert_2}';
const value='\\frac{3}{5}=60\\%';
for(const width of [780,392])await test(async(p,k,f,q)=>{
  const network=[];
  await p.route(/^https?:/,route=>{network.push(route.request().url());return route.abort()});
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  for(const theme of ['light','dark']){
    await p.emulateMedia({colorScheme:theme,reducedMotion:'reduce'});
    await p.evaluate(({text,theme})=>{
      state.inline=true;
      rillNative({type:'opened',documentId:theme==='light'?716:717,name:'Off-course.md',text});
    },{text,theme});
    const norms=q('#paper .rm-frac-norm');
    assert.equal(await norms.count(),2);
    assert.equal(await norms.locator('.rm-frac-index').count(),2);
    assert.equal(await q('#paper table math').count(),2);
    await p.mouse.move(width-4,740);
    await p.evaluate(async()=>{
      await document.fonts.ready;
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    });
    const title=await q('#paper h1').boundingBox(),last=await q('#paper p').last().boundingBox();
    const x=Math.max(0,Math.floor(title.x)-28),y=Math.floor(title.y)-18;
    const bottom=Math.ceil(last.y+last.height)+20;
    assert.ok(y>0&&bottom<750);
    assert.ok(await p.evaluate(y=>document.querySelector('#editor-header').getBoundingClientRect().bottom<=y&&
      scrollPane.scrollWidth<=scrollPane.clientWidth+1,y));
    const name='buoy-'+theme+(width<500?'-narrow':'')+'.png';
    await writeSample(name,await p.screenshot({animations:'disabled',clip:{x,y,width:width-2*x,height:bottom-y}}));
    console.log(name,width-2*x,bottom-y);
    await norms.last().click();
    const selected=()=>f.evaluate(e=>e.value.slice(e.selectionStart,e.selectionEnd));
    assert.equal(await selected(),ratio);
    await k.insertText(value);
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text.replace(ratio,value),true]);
    await k.press('Escape');
    assert.equal(await norms.count(),0);
    assert.ok((await q('#paper p math').textContent()).includes('60%'));
    await k.press('Meta+z');
    assert.equal(await selected(),ratio);
    await k.press('Escape');
    assert.equal(await norms.count(),2);
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  }
  assert.deepEqual(network,[]);
},{width,height:820,deviceScaleFactor:2});
console.log('The buoy note replaces a ratio with its value and restores the exact formula and selection offline');
