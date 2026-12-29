import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await f.fill('![已有](素材/旧图.png)');await k.press('Escape');
  await q('#view').click();await q('#picture-prefix').click();
  assert.equal(await q('#picture-encodeCopies').count(),0);
  assert.equal(await p.evaluate(()=>state.text),'![已有](素材/旧图.png)');
  const paths=['图/甲 乙.png','./图/甲%20乙.png','/站点/图.png','https://example.org/图.png','../图.png','%2e%2e/图.jpg'];
  assert.deepEqual(await p.evaluate(a=>a.map(x=>imageDestination(x)??null),paths),
    ['./图/甲%20乙.png','./图/甲%20乙.png','/站点/图.png','https://example.org/图.png',null,null]);
  await p.addInitScript(()=>{window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  await q('#insert-image-link').click();
  await q('#image-address [name=path]').fill('图/甲 (乙).png');
  await q('#image-address [type=submit]').click();
  assert.equal(await p.evaluate(()=>state.text),'![](./图/甲%20%28乙%29.png)');
  await q('#view').click();await q('#picture-encodeCopies').click();
  const rewrite=()=>p.evaluate(()=>['![🦀](old.png "说明")','<img src="old.png" width="120">'].map(
    src=>imageCopyTarget(src,'./草 稿.assets/图 (1).png')));
  const encoded='./草%20稿.assets/图%20%281%29.png';
  assert.deepEqual(await rewrite(),['![🦀]('+encoded+' "说明")','<img src="'+encoded+'" width="120">']);
  await p.reload();await q('body[data-ready]').waitFor();
  assert.equal((await rewrite())[0],'![🦀]('+encoded+' "说明")');
  await q('#view').click();await q('#picture-encodeCopies').click();await q('#picture-prefix').click();
  assert.equal((await rewrite())[0],'![🦀](<./草 稿.assets/图 (1).png> "说明")');
  assert.equal(await p.evaluate(()=>imageDestination('图.png')),'图.png');
});
