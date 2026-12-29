import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async p=>{
  const result=await p.evaluate(async()=>{
    const rows=[];
    for(const [ext,header] of [['PNG','\x89PNG\r\n\x1a\n'],['jpeg','\xff\xd8\xff'],
      ['jpg','\xff\xd8\xff'],['gif','GIF87a'],['GIF','GIF89a'],['webp','RIFF\0\0\0\0WEBP'],
      ['png','GIF89a'],['PNG','<svg/>'],['jpg',''],['gif','GIF'],['tiff','GIF89a'],['webp','RIFF1234WAVE']]){
      const file=new File([Uint8Array.from(header,x=>x.charCodeAt(0))],'图.'+ext);
      try{
        const blob=await workspaceRaster(file);
        rows.push([blob.type,blob.size===file.size]);
      }catch{rows.push(null)}
    }
    return rows;
  });
  assert.deepEqual(result,['png','jpeg','jpeg','gif','gif','webp'].map(ext=>['image/'+ext,true])
    .concat(Array(6).fill(null)));
});
