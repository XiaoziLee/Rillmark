import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from '../browser.mjs';
import {writeSample} from '../helpers/sample-png.mjs';

const text=await readFile('docs/images/Logo.md','utf8');
const images={};
for(const shade of ['light','dark']){
  const name='./stream-'+shade+'.png';
  const png=await readFile('docs/images/'+name);
  assert.equal(png.readUInt32BE(16),276);
  images[name]='data:image/png;base64,'+png.toString('base64');
}
const light='./stream-light.png',dark='./stream-dark.png';
const next=text.slice(0,text.lastIndexOf(light))+text.slice(text.lastIndexOf(light)).replace(light,dark);
assert.equal(text.split(light).length,3);
await test(async(p,k,f,q)=>{
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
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
  const open=(text,documentId)=>p.evaluate(({text,documentId})=>{
    state.inline=true;
    rillNative({type:'opened',text,name:'Logo.md',documentId});
  },{text,documentId});
  await open(text,291);
  const rows=q('#paper tbody tr'),bar=q('.mac-cell-picture');
  const original=rows.nth(1).locator('img:visible');
  const cell=q('#paper .grid-editor [data-col]:focus');
  const focus=()=>cell.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd));
  const check=async(expected,shade,editing=false)=>{
    // The editable preview is inside the cell, below the original Markdown.
    const target=editing?'.mac-cell-picture img':'#paper tbody tr:nth-child(2) img';
    await p.waitForFunction(([target,src])=>document.querySelector(target)?.src===src,[target,images[shade]]);
    const dimensions=await rows.locator('img:visible').evaluateAll(async list=>Promise.all(list.map(async el=>{
      await el.decode();
      return [el.alt,el.width,el.naturalWidth];
    })));
    assert.deepEqual(dimensions,[['River at 3x',92,276],['River at 1x',276,276]]);
    // A focused formula cell keeps a hidden copy for row sizing.
    for(const row of [rows.first(),rows.last()])
      assert.equal(await row.locator('mfrac:visible').count(),1);
    assert.equal(await rows.first().locator('img').getAttribute('src'),images[light]);
    assert.equal(await p.evaluate(()=>serialized()),expected);
  };
  await check(text,light);
  await original.click();
  assert.equal(await focus(),'River at 1x');
  await bar.locator('.mac-picture-address').click();
  assert.equal(await focus(),light);
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  await bar.locator('img').evaluate(img=>img.decode());
  await p.mouse.move(2,2);
  await p.evaluate(async()=>{
    await document.fonts.ready;
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
  });
  const y=Math.floor((await q('#paper thead').boundingBox()).y)-2;
  const box=await bar.boundingBox(),table=await q('#paper tbody').boundingBox();
  const source=await q('.mac-picture-source').boundingBox();
  const artwork=await bar.locator('img').boundingBox();
  assert.ok(artwork.y>=source.y+source.height);
  assert.ok(artwork.width===276&&artwork.height===276);
  const bottom=Math.ceil(Math.max(table.y+table.height,box.y+box.height))+16;
  assert.ok(box.x>=20&&box.x+box.width<860&&box.y>=y&&bottom<1000);
  await writeSample('picture.png',await p.screenshot({
    animations:'disabled',clip:{x:20,y,width:840,height:bottom-y}
  }));
  await k.type(dark);
  await check(next,dark,true);
  await k.press('Tab');
  await bar.waitFor({state:'detached'});
  await check(next,dark);
  await k.press('Meta+z');
  assert.equal(await focus(),light);
  await check(text,light,true);
  await k.press('Meta+Shift+z');await k.press('Meta+s');
  const saved=await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1).text);
  assert.equal(saved,next);
  await open(saved,292);await check(next,dark);
  assert.equal(await p.evaluate(()=>dirty),false);
},{width:880,height:1000,deviceScaleFactor:2});
console.log('Only the second icon changed through selection, typing, Tab, undo, redo, save and reopen');
