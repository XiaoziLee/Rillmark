import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from '../browser.mjs';
import {writeSample} from '../helpers/sample-png.mjs';

const text=await readFile('docs/mac-0.33.27/Shadow.md','utf8');
for(const width of [960,780])await test(async(p,k,f,q)=>{
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await p.addInitScript(()=>{
    window.__rillMac=true;
    window.sent=[];
    window.ipc={postMessage:raw=>sent.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,documentId)=>p.evaluate(({text,documentId})=>{
    state.inline=true;
    rillNative({type:'opened',text,name:'Shadow.md',documentId});
  },{text,documentId});
  await open(text,271);
  const row=q('#paper tbody tr').nth(1);
  const expr='\\frac{\\sin\\theta}{\\cos\\theta}',short='\\tan\\theta';
  const eq=row.locator('math'),cell=q('#paper .grid-editor [data-col]:focus');
  const focus=()=>cell.evaluate(el=>[el.value,el.value.slice(el.selectionStart,el.selectionEnd)]);
  assert.equal(await eq.locator('.rm-frac-function').count(),2);
  await eq.locator('mfrac mi').last().click();
  await q('.inline-preview mfrac').waitFor();
  assert.deepEqual(await focus(),['$'+expr+'$',expr]);
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  await p.mouse.move(3,3);
  const bottom=await p.evaluate(async()=>{
    await document.fonts.ready;
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    return Math.ceil(paper.lastElementChild.getBoundingClientRect().bottom);
  });
  assert.ok(bottom>400&&bottom<950,String(bottom));
  const narrow=width===780;
  const source=q('.mac-tex-float .mac-cell-tex-source');
  assert.equal(await source.count(),narrow?1:0);
  if(narrow){
    assert.equal(await source.locator('span').textContent(),expr);
    const panel=await source.boundingBox();
    assert.ok(panel.x>=0&&panel.x+panel.width<=width&&panel.y+panel.height<=bottom);
    assert.ok(await source.evaluate(el=>el.clientWidth>=el.scrollWidth&&el.clientHeight>=el.scrollHeight));
  }else assert.equal(await q('.mac-cell-sheet .mac-text-selection').evaluate(el=>{
    const bounds=el.closest('td').getBoundingClientRect();
    const r=el.getBoundingClientRect();
    return r.left>bounds.left&&r.right<bounds.right;
  }),true,'Keep the full TeX selection inside the photographed cell');
  // Frame the English note just below the Chinese table controls.
  const y=narrow?Math.floor((await q('#paper thead').boundingBox()).y)-2:32;
  const x=narrow?12:40;
  const shot=async(name,clip)=>{
    const png=await p.screenshot({animations:'disabled',clip});
    assert.equal(png.readUInt32BE(16),clip.width*(narrow?3:1));
    await writeSample(name+'.png',png);
  };
  for(const colorScheme of narrow?['light','dark']:['light']){
    await p.emulateMedia({colorScheme,reducedMotion:'reduce'});
    await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    const key=colorScheme==='dark'?'-dark':'';
    await shot(narrow?'narrow'+key:'shadow',{x,y,width:width-2*x,height:bottom+26-y});
    if(narrow){
      // The mobile detail shows the same column at reading size.
      const cellBox=await q('#paper thead th').nth(1).boundingBox();
      const bar=await q('.mac-tex-float').boundingBox();
      assert.ok(bar.x>=cellBox.x&&bar.x+bar.width<=cellBox.x+cellBox.width);
      await shot('detail'+key,{x:Math.floor(cellBox.x),y,width:Math.ceil(cellBox.width),height:Math.ceil(bar.y+bar.height+14)-y});
    }
  }
  const next=text.replace(expr,short);
  // One uninterrupted run should have one undo checkpoint even when
  // the preview switches from clipped to fully visible mid-edit.
  await k.type(short);
  assert.equal(await p.evaluate(()=>serialized()),next);
  await source.waitFor({state:'detached'});
  await k.press('Meta+z');
  assert.deepEqual(await focus(),['$'+expr+'$',expr]);
  if(narrow)await source.waitFor();
  assert.equal(await source.count(),narrow?1:0);
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  // Exercise a single insertion too. Leave the system clipboard alone.
  await k.insertText(short);
  assert.equal(await p.evaluate(()=>serialized()),next);
  assert.ok((await q('.inline-preview math').textContent()).includes('tan'));
  await k.press('Meta+z');
  assert.deepEqual(await focus(),['$'+expr+'$',expr]);
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  await k.press('Meta+Shift+z');await k.press('Meta+s');
  const saved=await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1).text);
  assert.equal(saved,next);await open(saved,272);
  assert.equal(await eq.locator('mfrac').count(),0);
  assert.ok((await eq.textContent()).includes('tan'));
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[next,false]);
},{width,height:1000,deviceScaleFactor:width===780?3:1});
console.log('The pine note at 960 and 780 pixels keeps all three rows through typing, one undo, insertion, redo, save and reopen');
