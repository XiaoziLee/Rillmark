import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const source='~~~mermaid\ngraph LR; A[阅读] --> B[记录]\n~~~\n\n正文';
await test(async(p,k,f,q)=>{
  // Exercise Chromium's real ClipboardItem and PNG encoder without writing
  // or reading the user's clipboard. Paste the exact resulting bytes back.
  await p.evaluate(text=>{
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
      async write(items){
        if(items.length!==1||items[0].types.join()!=='image/png')throw Error('意外的剪贴板类型');
        window.pixels=await items[0].getType('image/png');
      }
    }});
    loadFile({name:'图表.md',text});
  },source);
  const chart=q('.diagram-flow'),menu=q('.diagram-menu');
  const rightClick=()=>chart.locator('text').last().click({button:'right'});
  await rightClick();
  const box=await menu.boundingBox();
  assert.ok(box&&box.x>=0&&box.y>=0&&box.x+box.width<=390&&box.y+box.height<=600);
  assert.equal(await f.count(),0);
  await k.press('End');assert.match(await menu.locator(':focus').textContent(),/JPG/);
  await k.press('Escape');assert.equal(await menu.count(),0);
  await q('.diagram-view').focus();await k.press('Shift+F10');
  await k.press('Enter');
  await p.waitForFunction(()=>window.pixels?.size>0&&document.querySelector('#toast').textContent.includes('已复制'));
  assert.deepEqual(await p.evaluate(()=>[state.text,dirty]),[source,false]);
  const original=await chart.evaluate(svg=>[svg.width.baseVal.value,svg.height.baseVal.value]);
  await q('#paper p').click();await k.press('End');
  await f.evaluate(el=>{
    const dt=new DataTransfer();
    dt.items.add(new File([pixels],'流程图.png',{type:pixels.type}));
    const event=new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true});
    // Firefox constructs an empty transfer for synthetic ClipboardEvents.
    // Supply only the test's generated bitmap, never the system clipboard.
    if(!event.clipboardData?.files.length)Object.defineProperty(event,'clipboardData',{value:dt});
    el.dispatchEvent(event);
  });
  const pasted=q('#paper img[alt="流程图"]');
  await pasted.waitFor();
  assert.deepEqual(await pasted.evaluate(async img=>{await img.decode();return [img.naturalWidth,img.naturalHeight]}),original.map(v=>v*2));
  assert.equal(await chart.count(),1);
  assert.ok(await p.evaluate(async()=>{
    const data=await diagramBase64(pixels);
    return state.text.includes('![流程图](data:image/png;base64,'+data+')');
  }));
  await k.press('Control+z');
  assert.deepEqual(await p.evaluate(()=>[state.text,dirty]),[source,false]);
  await k.press('Escape');
  for(const [label,ext] of [['SVG','svg'],['PNG','png'],['JPG','jpg']]){
    await rightClick();
    const download=p.waitForEvent('download');
    await menu.getByText('另存为 '+label+'…').click();
    const result=await download;
    assert.equal(result.suggestedFilename(),'图表-图表.'+ext);
    const bytes=await readFile(await result.path());
    assert.ok(bytes.length>100);
  }
  await p.evaluate(()=>{navigator.clipboard.write=async()=>{throw Error('用户拒绝')}});
  await rightClick();await menu.getByText('复制图片').click();
  await p.waitForFunction(()=>document.querySelector('#toast').textContent.includes('请另存 PNG'));
  assert.deepEqual(await p.evaluate(()=>[state.text,dirty]),[source,false]);
},{width:390,height:600});

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    Object.defineProperty(navigator,'platform',{value:'MacIntel'});
    window.messages=[];
    window.ipc={postMessage:raw=>{const m=JSON.parse(raw);if(m.op==='exportDiagram')messages.push(m)}};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(text=>rillNative({type:'opened',name:'样稿.md',text,documentId:11}),source);
  await q('.diagram-export').selectOption('copy');
  await p.waitForFunction(()=>messages.length===1);
  const copy=await p.evaluate(()=>messages[0]);
  assert.equal(copy.documentId,11);
  assert.equal(copy.format,'clipboard');
  assert.match(copy.data,/^iVBORw0KGgo/);
  await p.evaluate(()=>rillNative({type:'diagramClipboard',message:'已复制图表图片'}));
  assert.equal(await q('#toast').textContent(),'已复制图表图片');
  const limits=await p.evaluate(()=>[[18000,18000],[90,18000],[18000,85]].map(([w,h])=>{
    const {width,height}=diagramBitmap('<svg width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'"></svg>');
    return width<=8192&&height<=8192&&width*height<=12000000;
  }));
  assert.deepEqual(limits,[true,true,true]);
  await p.evaluate(()=>{
    const select=document.querySelector('.diagram-export');
    select.value='copy';select.dispatchEvent(new Event('change'));
    rillNative({type:'opened',name:'其他文稿.md',text:'其他文稿',documentId:12});
  });
  await q('#paper p').waitFor();
  assert.equal(await p.evaluate(()=>messages.length),1);
});
console.log('Diagram context menu, PNG clipboard round-trip, paste undo, native size and stale guards OK');
