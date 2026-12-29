import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {inflateSync} from 'node:zlib';
import {test} from './browser.mjs';

// Rebuild the original sfnt from the embedded WOFF. This fails for a missing
// table, a subset, renamed glyphs, changed metrics or modified MATH constants.
const pageText = await readFile(process.env.RILLMARK_PREVIEW==='1'?'target/preview/index.html':'dist/index.html','utf8');
const otf = await readFile('assets/lm-math/latinmodern-math.otf');
const matches = [...pageText.matchAll(/data:font\/woff;base64,([a-zA-Z0-9+/=]+)/g)];
assert.equal(matches.length,1);
const woff = Buffer.from(matches[0][1],'base64');
assert.equal(woff.toString('ascii',0,8),'wOFFOTTO');
assert.equal(woff.readUInt32BE(8),woff.length);
assert.equal(woff.readUInt32BE(16),otf.length);
assert.ok(woff.length < otf.length * .7);
const restored = Buffer.alloc(otf.length);
const count = woff.readUInt16BE(12);
const power = Math.floor(Math.log2(count));
restored.write('OTTO');
restored.writeUInt16BE(count,4);
restored.writeUInt16BE(16 << power,6);
restored.writeUInt16BE(power,8);
restored.writeUInt16BE(count*16 - (16 << power),10);
const directory = [];
for (let i = 0; i < count; i++) {
  const entry = 44 + 20*i;
  directory.push({i,entry,offset:woff.readUInt32BE(entry+4)});
}
let cursor = 12 + 16*count;
for (const {i,entry,offset} of directory.sort((a,b) => a.offset-b.offset)) {
  const len = woff.readUInt32BE(entry+12);
  const binary = woff.subarray(offset,offset+woff.readUInt32BE(entry+8));
  const bytes = binary.length < len ? inflateSync(binary) : binary;
  assert.equal(bytes.length,len);
  const to = 12+16*i;
  woff.copy(restored,to,entry,entry+4);
  woff.copy(restored,to+4,entry+16,entry+20);
  restored.writeUInt32BE(cursor,to+8);
  restored.writeUInt32BE(len,to+12);
  bytes.copy(restored,cursor);
  cursor += (len+3)&~3;
}
assert.ok(restored.equals(otf));
assert.ok(restored.includes(Buffer.from('MATH')));

await test(async (page,keys,field,q) => {
  const status = () => page.evaluate(() => [...document.fonts]
    .filter(f => f.family.includes('Latin Modern Math')).map(f => f.status));
  assert.deepEqual(await status(),['unloaded']);
  await field.fill('普通文稿');
  await keys.press('Escape');
  await page.evaluate(() => document.fonts.ready);
  assert.deepEqual(await status(),['unloaded']);
  await page.evaluate(() => loadFile({name:'示例.md',text:'$$\\sqrt{x_i^2}$$'}));
  await q('math').waitFor();
  await page.evaluate(() => document.fonts.ready);
  assert.deepEqual(await status(),['loaded']);
  assert.match(await q('msqrt').evaluate(el => getComputedStyle(el).fontFamily),/Latin Modern Math/);
});
console.log('Lossless Latin Modern Math WOFF round trip and first-equation loading OK');
