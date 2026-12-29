import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(20000);
  await p.evaluate(async()=>{
    const hidden=('<!-- '+ '字'.repeat(15500)+' -->\n\n').repeat(48);
    const source='# 场景\n\n'+'a'.repeat(100000)+'<!--个人笔记-->[草稿](../未发表/片段.md)\n\n'+hidden;
    await webOpen(new File([source],'图像.md'));
    // Observe the rasterizer boundary without building an intentionally
    // oversized canvas. Actual PNG pixels are exercised in stream-image.
    window.rasters=[];
    documentImageExport.save=(article,_css,_options,name,current)=>{
      rasters.push({name,current:current(),includes:article.querySelector('.stream-source')?.textContent
        .includes('<!--个人笔记-->[草稿](../未发表/片段.md)')});
    };
  });
  const dialog=q('#stream-print-progress'),commit=dialog.getByRole('button',{name:'保留源码并导出图片'});
  const open=async()=>{
    await q('#export').click();await q('#export-image').click();
    await q('#image-settings [type=submit]').click();
    await commit.waitFor();
    assert.match(await dialog.innerText(),/超长块.*图片.*源码.*注释.*路径/);
    assert.equal(await p.evaluate(()=>rasters.length),0);
    assert.equal(await dialog.evaluate(d=>d.querySelector('button')===document.activeElement),true);
  };
  await open();await k.press('Enter');await dialog.waitFor({state:'detached'});
  assert.deepEqual(await p.evaluate(()=>[rasters.length,pageBusy,dirty]),[0,false,false]);
  await open();await commit.click();await dialog.waitFor({state:'detached'});
  assert.deepEqual(await p.evaluate(()=>rasters),[{name:'图像',current:true,includes:true}]);
  assert.equal(await p.evaluate(()=>pageBusy||dirty),false);
});
console.log('Long image exports require explicit consent before rendering fallback source');
