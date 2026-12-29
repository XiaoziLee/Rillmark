import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>window.ipc={postMessage:()=>{}});
  const open=async()=>{
    await p.reload();await q('body[data-ready]').waitFor();
    await q('#workspace').click();
    await p.evaluate(()=>rillNative({type:'cancelled'}));
  };
  await open();
  const panel=q('#workspace-panel'),handle=q('#workspace-size');
  const width=async()=>Math.round((await panel.boundingBox()).width);
  const initial=await width();
  const {x,y}=await handle.boundingBox();
  await p.mouse.move(x+4,y+50);await p.mouse.down();
  await p.mouse.move(x+104,y+50);await p.mouse.up();
  assert.equal(await width(),initial+100);
  await handle.press('ArrowRight');
  assert.equal(await width(),initial+110);
  await open();
  assert.equal(await width(),initial+110);
  await handle.press('End');
  assert.ok(await width()<=541);
  await handle.press('Home');
  assert.equal(await width(),224);
  assert.equal(await handle.getAttribute('aria-valuenow'),'224');
  await handle.dblclick();
  assert.equal(await width(),initial);
  await p.setViewportSize({width:375,height:730});
  assert.ok(await handle.isHidden());
})
