import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';

// WebKit attaches a platform EXIF block to screenshots and canvas PNGs.
// Save only image data and color information in the shareable example.
export async function writeSample(name,data){
  assert.equal(data.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  const parts=[data.subarray(0,8)];
  for(let i=8;i<data.length;){
    const next=i+12+data.readUInt32BE(i),tag=data.toString('ascii',i+4,i+8);
    assert.ok(next<=data.length);
    if(['IHDR','sRGB','gAMA','cHRM','PLTE','tRNS','IDAT','IEND'].includes(tag))
      parts.push(data.subarray(i,next));
    i=next;
  }
  assert.equal(parts.at(-1).toString('ascii',4,8),'IEND');
  await writeFile('test-results/'+name,Buffer.concat(parts));
}
