// Capture the actual Mac writing view in both themes. Only the included
// Markdown and two project icons are passed to the editor.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from '../browser.mjs';
import {writeSample} from '../helpers/sample-png.mjs';

const text=await readFile('docs/images/River.md','utf8');
const images={};
for(const theme of ['light','dark']){
  const name='./stream-'+theme+'.png';
  images[name]='data:image/png;base64,'+(await readFile('docs/images/'+name)).toString('base64');
}
const [first,last]=Object.keys(images);
for(const width of [780,392])await test(async(p,k,f,q)=>{
  const network=[];
  await p.route(/^https?:/,r=>{network.push(r.request().url());return r.abort()});
  await p.addInitScript(images=>{
    window.__rillMac=true;
    window.sent=[];
    window.ipc={postMessage:raw=>{
      const m=JSON.parse(raw);
      if(m.op==='image')queueMicrotask(()=>receiveImage(m.path,images[m.path]||null));
      else sent.push(m);
    }};
  },images);
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,id)=>p.evaluate(({text,id})=>{
    state.inline=true;
    rillNative({type:'opened',text,name:'River.md',documentId:id});
  },{text,id});
  const picture=q('#paper img'),source=q('.mac-picture-source');
  const selected=()=>f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd));
  for(const theme of ['light','dark']){
    await p.emulateMedia({colorScheme:theme,reducedMotion:'reduce'});
    await open(text,theme==='light'?501:502);
    await picture.evaluate(i=>i.decode());
    await picture.click();
    assert.equal(await selected(),'River at dawn');
    await p.mouse.move(width-5,750);
    await picture.evaluate(i=>i.decode());
    await p.evaluate(async()=>{
      await document.fonts.ready;
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    });
    const heading=await q('#paper h1').boundingBox(),lastLine=await q('#paper p').last().boundingBox();
    const image=await picture.boundingBox(),line=await source.boundingBox();
    assert.ok(image.y>=line.y+line.height-1&&image.x>=0&&image.x+image.width<=width);
    assert.ok(await q('#paper mfrac .rm-frac-parens').count());
    const x=Math.max(0,Math.floor(heading.x)-28),y=Math.floor(heading.y)-18;
    const bottom=Math.ceil(lastLine.y+lastLine.height)+18;
    assert.ok(y>0&&bottom<960,JSON.stringify({x,y,bottom}));
    assert.ok(await p.evaluate(y=>document.querySelector('#editor-header').getBoundingClientRect().bottom<=y,y));
    const name='river-'+theme+(width<500?'-narrow':'')+'.png';
    await writeSample(name,await p.screenshot({animations:'disabled',clip:{x,y,width:width-2*x,height:bottom-y}}));
    console.log(name,width-2*x,bottom-y);
  }
  await k.type('Sunrise');
  assert.equal(await p.evaluate(()=>serialized()),text.replace('River at dawn','Sunrise'));
  await k.press('Meta+z');assert.equal(await selected(),'River at dawn');
  await q('.mac-picture-source .mac-link-address').click();assert.equal(await selected(),first);
  await k.type(last);
  await p.waitForFunction(src=>paper.querySelector('img')?.src===src,images[last]);
  await k.press('Escape');await k.press('Meta+s');
  const saved=await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1).text);
  assert.equal(saved,text.replace(first,last));
  await open(saved,503);await picture.evaluate(i=>i.decode());
  assert.equal(await picture.getAttribute('data-path'),last);
  assert.equal(await p.evaluate(()=>dirty),false);
  assert.deepEqual(network,[]);
},{width,height:1000,deviceScaleFactor:2});
console.log('The README sample preserves the equation and source through typing, undo, path replacement, save and reopen');
