import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const original='\ufeff🌏 [第一处][ref] [第二处][Ref] [REF] 与 ![图片][封面] 和 ![封面][]\r\n\r\n'+
    '[REF]: <./fig/文 档.md#小节> "说明"\r\n\r\n[ref]: ./fig/重复.md\n\n'+
    '[封面]:\n  ./fig/图.png "图题"\r\n\r\n[未引用]: ./fig/unused.md';
  const rename=text=>p.evaluate(text=>{
    const current={name:'正文.md'},dir={name:'fig',folder:true,entries:[]};
    const root={entries:[current,dir]},catalog={root:()=>root,current:e=>e===current};
    loadFile({name:'正文.md',text});
    const plan=workspaceReferencePlan(catalog,dir);
    dir.name='图版';plan();
  },text);
  await rename(original);
  const panel=q('#workspace-references');
  assert.deepEqual(await panel.locator('s').allTextContents(),['./fig/文 档.md','./fig/图.png']);
  assert.deepEqual(await panel.locator('small').allTextContents(),['文稿定义 [REF]，共 3 处引用','图片定义 [封面]，共 2 处引用']);
  await panel.locator('input').last().uncheck();await panel.locator('button').last().click();
  const expected=original.replace('./fig/文 档.md','./'+encodeURIComponent('图版')+'/'+encodeURIComponent('文 档.md'));
  assert.equal(await p.evaluate(()=>serialized()),expected);
  await k.press('Control+z');assert.equal(await p.evaluate(()=>serialized()),original);
  await k.press('Control+y');assert.equal(await p.evaluate(()=>serialized()),expected);
  await rename('---\ntypora-root-url: media\n---\n\n'+original.slice(1));
  assert.deepEqual(await panel.locator('s').allTextContents(),['./fig/文 档.md']);
  await k.press('Escape');
  assert.equal(await p.evaluate(()=>dirty),false);
});
console.log('Move shared definitions once, preserve titles and fragments, skip shadows, untouched references and custom image roots');
