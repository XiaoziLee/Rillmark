// Capture the in-app layout after the exact title edit on both README pages.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from '../browser.mjs';
import {writeSample} from '../helpers/sample-png.mjs';

const text=await readFile('docs/mac-0.33.33/Garden.md','utf8');
const next=text.replace('Adding a path\n-------------','### Adding a path');
for(const width of [780,392])await test(async(p,k,f,q)=>{
  const network=[];
  await p.route(/^https?:/,route=>{network.push(route.request().url());return route.abort()});
  await p.addInitScript(()=>{
    window.__rillMac=true;window.messages=[];
    window.ipc={postMessage:raw=>messages.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  for(const theme of ['light','dark']){
    await p.emulateMedia({colorScheme:theme,reducedMotion:'reduce'});
    await p.evaluate(({text,theme})=>{
      state.inline=true;
      rillNative({type:'opened',documentId:theme==='light'?611:612,name:'Garden.md',text});
    },{text,theme});
    const h=q('#paper h2');
    assert.equal(await h.textContent(),'Adding a path');
    await h.click();await k.press('Meta+3');await k.press('Meta+ArrowRight');
    assert.equal(await q('.inline-sheet h3').textContent(),'Adding a path');
    assert.equal(await f.inputValue(),'### Adding a path');
    assert.equal(await q('#paper .rm-frac-brackets').count(),1);
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[next,true]);
    await p.mouse.move(width-4,700);
    await p.evaluate(async()=>{
      await document.fonts.ready;
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    });
    const title=await q('#paper h1').boundingBox(),last=await q('#paper p').last().boundingBox();
    const x=Math.max(0,Math.floor(title.x)-28),y=Math.floor(title.y)-18;
    const bottom=Math.ceil(last.y+last.height)+20;
    assert.ok(y>0&&bottom<700);
    assert.ok(await p.evaluate(y=>document.querySelector('#editor-header').getBoundingClientRect().bottom<=y,y));
    const name='garden-'+theme+(width<500?'-narrow':'')+'.png';
    await writeSample(name,await p.screenshot({animations:'disabled',clip:{x,y,width:width-2*x,height:bottom-y}}));
    console.log(name,width-2*x,bottom-y);
    await k.press('Meta+/');
    assert.equal(await f.inputValue(),next);
    await k.press('Meta+z');
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
    await k.press('Meta+/');await k.press('Escape');
    assert.equal(await q('#paper h2').textContent(),'Adding a path');
    await q('#paper mfrac').click();
    assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'\\frac{[x+2]^2}{x^2}');
  }
  assert.deepEqual(network,[]);
},{width,height:800,deviceScaleFactor:2});
console.log('Both themes and widths change level, show the resulting source, undo, then enter the bracketed fraction');
