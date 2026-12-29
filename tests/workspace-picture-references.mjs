import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.ipc={postMessage:()=>{}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const original=[
    '[![封面](<./fig/A 1.png> "图 1")](a.md#标题)',
    '<img src="fig/B.jpg" alt="样例" width="180" />',
    '![远图](https://example.org/C.jpg) ![绝对](/a.png) ![跳出](../../b.png)',
    '`![示例](c.png)`',
    '![共享][img]','[img]: ./fig/f.png'
  ].join('\r\n\r\n');
  await p.evaluate(text=>{
    const current={name:'正文.md'},dest={name:'归档',folder:true,entries:[]};
    const root={entries:[current,dest]},catalog={root:()=>root,current:e=>e===current};
    loadFile({name:'正文.md',text});
    const offer=workspaceReferencePlan(catalog,current);
    root.entries.shift();dest.entries.push(current);offer();
  },original);
  const panel=q('#workspace-references');
  assert.deepEqual(await panel.locator('s').allTextContents(),['./fig/A 1.png','a.md','fig/B.jpg','./fig/f.png']);
  assert.deepEqual(await panel.locator('span').allTextContents(),['../fig/A%201.png','../a.md','../fig/B.jpg','../fig/f.png']);
  assert.equal(await panel.getByRole('checkbox',{name:/更新图片路径/}).count(),2);
  assert.equal(await p.evaluate(()=>serialized()),original);
  await panel.locator('button').last().click();
  const expected=original.replace('<./fig/A 1.png>','../fig/A%201.png').replace('](a.md','](../a.md').replace('src="fig','src="../fig').replace('[img]: ./','[img]: ../');
  assert.equal(await p.evaluate(()=>serialized()),expected);
  await k.press('Control+z');
  assert.equal(await p.evaluate(()=>serialized()),original);
  await k.press('Control+y');
  assert.equal(await p.evaluate(()=>serialized()),expected);
  await p.evaluate(()=>{
    const current={name:'正文.md'},images={name:'fig',folder:true,entries:[]};
    const root={entries:[current,images]},catalog={root:()=>root,current:e=>e===current};
    window.relocatePictureFolder=text=>{
      images.name='fig';loadFile({name:'正文.md',text});
      const offer=workspaceReferencePlan(catalog,images);
      images.name='图片';offer();
    };
    relocatePictureFolder('---\ntypora-root-url: ./site\n---\n![a](fig/A.png)');
  });
  assert.ok(await panel.isHidden());
  await p.evaluate(()=>relocatePictureFolder('![a](fig/A.png) ![b](fig/B.png) ![c](other/C.png)'));
  assert.equal(await panel.locator('input').count(),2);
  await panel.locator('input').first().uncheck();
  await panel.locator('button').last().click();
  assert.equal(await p.evaluate(()=>state.text),'![a](fig/A.png) ![b]('+encodeURIComponent('图片')+'/B.png) ![c](other/C.png)');
},{width:360,height:570});
console.log('Folder moves rebase images, captions and enclosing document links independently and skip site-rooted views');
