// Reproduce the Mac editing surface with the release HTML and a local fixture.
// The outer AppKit window and menu bar are deliberately outside the image.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from '../browser.mjs';

const name='试写-灰度.md';
const text=readFileSync('docs/'+name,'utf8');
await test(async(page,key,field,q)=>{
  await page.addInitScript(()=>{
    window.__rillMac=true;
    window.ipc={postMessage(){}};
  });
  await page.emulateMedia({colorScheme:'light'});
  await page.reload();await q('body[data-ready]').waitFor();
  await page.mouse.move(700,250);
  await page.evaluate(({name,text})=>rillNative({type:'opened',documentId:15,name,text,
    size:new TextEncoder().encode(text).length}),{name,text});
  const command=command=>page.evaluate(command=>rillNative({type:'menu',command}),command);
  const shot=async id=>{
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(requestAnimationFrame)});
    assert.deepEqual(await page.evaluate(()=>[serialized(),dirty,paper.scrollWidth<=paper.clientWidth]),[text,false,true]);
    await page.screenshot({path:'test-results/mac-'+id+'.png',animations:'disabled'});
  };
  assert.ok(await q('body.mac-writing').isVisible());
  assert.ok(await q('#tools').isHidden());
  await command('mac-outline');
  await q('#outline-panel.docked').waitFor();
  await shot('writing');
  await q('.block.math math').first().click();
  await q('.mac-equation').waitFor();
  await q('.equation-preview mtable').first().waitFor();
  await shot('formula');
  await key.press('Escape');
  await q('td').last().click();
  await q('.grid-size').click();
  await q('.mac-grid-size [data-h="5"][data-w="4"]').hover();
  assert.equal(await q('.mac-grid-size .included').count(),20);
  await shot('table');
  await key.press('Escape');
  await key.press('Escape');
  await command('mac-outline');
  await command('mac-ocean');
  await shot('ocean');
},{width:1152,height:868});
console.log('Mac fixture rendered without modifying its Markdown in four editing views');
