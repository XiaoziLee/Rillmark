import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// Compare image pixels from this browser, independent of its font set,
// compression level and metadata. The reference numbers are literal text.
await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(16000);
  const text='# 河岸\n\n### 沙滩\n\n## 灯塔\n\n# 河岸';
  const reference='# 1\u00a0河岸\n\n### 1.1\u00a0沙滩\n\n## 1.2\u00a0灯塔\n\n# 2\u00a0河岸';
  async function png(source,mode='off',large=false){
    await p.evaluate(async({source,mode,large})=>{
      if(large){
        const hidden=('<!-- '+'山'.repeat(16000)+' -->\n\n').repeat(48);
        await webOpen(new File([hidden,source],'河岸.md'));
      }else loadFile({name:'河岸.md',text:source});
      if(state.large!==large)throw Error('wrong fixture');
      sectionNumbers.set(mode);
    },{source,mode,large});
    await q('#export').click();await q('#export-image').click();
    await q('#image-settings [name=width]').fill('420');
    const download=p.waitForEvent('download');
    await q('#image-settings button[type=submit]').click();
    const bytes=await readFile(await (await download).path());
    return 'data:image/png;base64,'+bytes.toString('base64');
  }
  const plain=await png(text),literal=await png(reference),automatic=await png(text,'tree');
  const full=await png(text,'tree',true);
  const differences=await p.evaluate(async images=>{
    const pixels=await Promise.all(images.map(async url=>{
      const image=new Image();image.src=url;await image.decode();
      const canvas=document.createElement('canvas');
      canvas.width=image.width;canvas.height=image.height;
      const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
      return ctx.getImageData(0,0,image.width,image.height).data;
    }));
    const [expected,...rest]=pixels;
    return rest.map(bytes=>{
      if(expected.length!==bytes.length)return -1;
      let diff=0;
      for(let i=0;i<bytes.length;i++)if(expected[i]!==bytes[i])diff++;
      return diff;
    });
  },[literal,plain,automatic,full]);
  assert.ok(differences[0]>100,differences);
  assert.deepEqual(differences.slice(1),[0,0]);
});
console.log('Normal and long PNG heading numbers match literal text pixel for pixel');
