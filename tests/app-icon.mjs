import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';
const png=await readFile('assets/Rillmark-64.png');
await test(async p=>{
  const result=await p.evaluate(async()=>{
    const [link]=document.querySelectorAll('link[rel=icon]');
    const icon=new Image();
    icon.src=link.href;
    await icon.decode();
    return [link.type,link.sizes.value,icon.naturalWidth,icon.naturalHeight,link.href];
  });
  assert.deepEqual(result.slice(0,4),['image/png','64x64',64,64]);
  assert.ok(result[4]==='data:image/png;base64,'+png.toString('base64'));
});
console.log('The offline tab icon decodes from the exact 64 px Windows and desktop asset');
