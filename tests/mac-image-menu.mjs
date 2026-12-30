import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const a='![月](./moon.png)',b='![月](./moon.png)',c='![月][moon]';
  const prefix='🫧 `![例](a.png)` '+a+' 和 ';
  const suffix=' 然后 '+c+'。\n\n[moon]: ./moon.png';
  const text=prefix+b+suffix;
  const images=q('.inline-sheet img');
  const button=name=>q('#picture-menu').getByRole('button',{name});
  async function open(){
    await p.evaluate(async text=>{
      sent.length=0;
      loadFile({name:'Moon.md',text});
      const canvas=document.createElement('canvas');canvas.width=40;canvas.height=24;
      for(const m of sent)if(m.op==='image')receiveImage(m.path,canvas.toDataURL());
      draw(text.indexOf('![月]')+2);
      await Promise.all([...paper.querySelectorAll('img')].map(i=>i.decode()));
    },text);
    assert.equal(await images.count(),3);
  }
  async function menu(index){
    // The open source retains its own preview, before the other two.
    await images.nth(index+1).click({button:'right'});
    await q('#picture-menu').waitFor();
    await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    assert.equal(await images.count(),3);
  }
  const result=()=>p.evaluate(()=>[serialized(),dirty]);
  await open();
  await menu(1);
  assert.equal(await button('移除此处引用').isDisabled(),true);
  await k.press('Escape');
  await menu(0);await button('移除此处引用').click();
  assert.deepEqual(await result(),[prefix+suffix,true]);
  await k.press('Meta+z');assert.deepEqual(await result(),[text,false]);

  await open();
  await k.insertText('小');
  await menu(0);await button('图片尺寸与副本…').click();
  await q('#image-size input[name=ratio]').fill('45');
  await q('#image-size button[type=submit]').click();
  const changed=prefix.replace('![月]','![小月]');
  assert.deepEqual(await result(),[changed+'<img src="./moon.png" alt="月" width="45%" />'+suffix,true]);
  await k.press('Meta+z');assert.deepEqual(await result(),[changed+b+suffix,true]);
  await k.press('Meta+z');assert.deepEqual(await result(),[text,false]);

  await open();
  await menu(0);await button('编辑此处引用').click();
  assert.equal(await f.evaluate(el=>active.start+el.selectionStart),prefix.length+1);
  assert.deepEqual(await result(),[text,false]);
  await menu(0);
  await p.evaluate(()=>loadFile({name:'Other.md',text:'另一篇'}));
  assert.equal(await q('#picture-menu').count(),0);
  assert.deepEqual(await result(),['另一篇',false]);
});
console.log('Live image commands use the clicked source interval even with identical URLs, code, shared references and an open label');
