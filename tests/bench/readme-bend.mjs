// Recreate the README with WebKit, then carry out the steps it describes.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from '../browser.mjs';
import {writeSample} from '../helpers/sample-png.mjs';

const text=await readFile('docs/mac-0.33.32/Bend.md','utf8');
for(const width of [780,392])await test(async(p,k,f,q)=>{
  const network=[];
  await p.route(/^https?:/,route=>{network.push(route.request().url());return route.abort()});
  await p.addInitScript(()=>{
    window.__rillMac=true;window.messages=[];
    window.ipc={postMessage:raw=>messages.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,documentId)=>p.evaluate(({text,documentId})=>{
    rillNative({type:'opened',documentId,name:'Bend.md',text});
  },{text,documentId});
  const refs=q('#paper .footnote-ref');
  const note=q('#paper aside.mac-definition');
  const back=note.locator('.footnote-back');
  for(const theme of ['light','dark']){
    await p.emulateMedia({colorScheme:theme,reducedMotion:'reduce'});
    const id=theme==='light'?601:603;
    await open(text,id);
    assert.deepEqual(await refs.allTextContents(),['map','map']);
    await refs.last().hover();
    await q('#footnote-preview').waitFor();
    assert.equal(await q('#footnote-preview').textContent(),'Look for the footbridge at mile 3.');
    await refs.last().click({modifiers:['Meta']});
    assert.ok(await note.evaluate(e=>document.activeElement===e));
    await note.locator('em').click();
    assert.deepEqual(await back.allTextContents(),['↩1','↩2']);
    await p.mouse.move(width-4,700);
    await p.evaluate(async()=>{
      await document.fonts.ready;
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    });
    const heading=await q('#paper h1').boundingBox(),last=await note.boundingBox();
    const x=Math.max(0,Math.floor(heading.x)-28),y=Math.floor(heading.y)-18;
    const bottom=Math.ceil(last.y+last.height)+20;
    assert.ok(y>0&&bottom<700,JSON.stringify({x,y,bottom}));
    assert.ok(await p.evaluate(y=>document.querySelector('#editor-header').getBoundingClientRect().bottom<=y,y));
    for(const link of [...await back.all(),...await refs.all()]){
      const box=await link.boundingBox();
      assert.ok(box.x>=x&&box.x+box.width<=width-x&&box.y>y&&box.y+box.height<bottom);
    }
    const name='bend-'+theme+(width<500?'-narrow':'')+'.png';
    await writeSample(name,await p.screenshot({animations:'disabled',clip:{x,y,width:width-2*x,height:bottom-y}}));
    console.log(name,width-2*x,bottom-y);
    await k.press('Meta+ArrowRight');await k.press('ArrowLeft');
    await k.press('Backspace');await k.type('4');
    const saved=text.replace('mile 3','mile 4');
    assert.equal(await p.evaluate(()=>serialized()),saved);
    await back.last().click();
    assert.ok(await refs.last().evaluate(e=>document.activeElement===e));
    assert.equal(await p.evaluate(()=>state.caret),text.indexOf('[^map]',text.indexOf('dusk')));
    await k.press('Meta+s');
    assert.equal(await p.evaluate(()=>messages.filter(m=>m.op==='save').at(-1)?.text),saved);
    await open(saved,id+1);
    await refs.first().hover();await q('#footnote-preview').waitFor();
    assert.equal(await q('#footnote-preview').textContent(),'Look for the footbridge at mile 4.');
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[saved,false]);
  }
  assert.deepEqual(network,[]);
},{width,height:800,deviceScaleFactor:2});
console.log('Both themes and widths follow the second citation, edit the note, return to dusk, save and reopen');
