import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(12000);
  await p.addInitScript(()=>{
    window.__rillMac=true;
    window.ipc={postMessage(){}};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const turn=()=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))));
  const layout=()=>p.evaluate(()=>{
    const pane=scrollPane.getBoundingClientRect(),top=scrollPane.scrollTop;
    const rows=[...paper.querySelectorAll('.flow-run')].map(el=>el.getBoundingClientRect());
    return {top,view:pane.height,count:rows.length,excess:rows.at(-1).bottom-pane.bottom,
      missing:rows.slice(1).some((r,i)=>Math.abs(r.top-rows[i].bottom)>1),
      before:rows.at(-1).top-pane.bottom,first:rows[0].top-pane.top};
  });
  for(const [i,atom] of ['首段 **测试** 与中文输入响应。👩🏽‍💻 ',
                          String.raw`首段 $\frac{1}{\sqrt{x+1}}$ 与中文输入响应。 `].entries()){
    const line=atom.repeat(Math.floor(65536/Buffer.byteLength(atom)));
    const text=line+' '.repeat(65536-Buffer.byteLength(line));
    const verify=info=>{
      assert.equal(info.top,0);
      assert.ok(info.first>=0&&info.first<60);
      assert.equal(info.missing,false);
      assert.ok(info.excess>=-1&&info.before<info.view*.12,JSON.stringify(info));
    };
    const immediate=await p.evaluate(({text,i})=>{
      rillNative({type:'opened',documentId:i+1,name:'Light.md',large:true,
        page:0,offset:0,next:PAGE,size:80*PAGE,text});
      return paper.lastElementChild.getBoundingClientRect().bottom-scrollPane.getBoundingClientRect().bottom;
    },{text,i});
    assert.ok(immediate>=-1,'cover the first screen synchronously');
    await turn();verify(await layout());
    for(const [width,height] of [[640,495],[1220,1220],[1020,800]]){
      await p.setViewportSize({width,height});
      await turn();await turn();verify(await layout());
    }
    await p.evaluate(()=>{
      window.other=paper.querySelectorAll('.flow-run')[1]?.firstElementChild;
      draw(0);
    });
    await turn();
    assert.ok(await p.evaluate(()=>other?.isConnected),'no redraw of neighbouring source runs');
    const field=await f.inputValue();
    assert.ok(field===line.slice(0,field.length)&&field.length<1150);
    assert.ok(await p.evaluate(()=>active.field===document.activeElement));
    await p.evaluate(()=>{scrollPane.scrollTop=scrollPane.clientHeight*.8});
    await turn();await turn();
    const moved=await layout();
    assert.ok(moved.top>100&&moved.excess>moved.view&&!moved.missing,JSON.stringify(moved));
    await p.evaluate(()=>{scrollPane.scrollTop=0});
    await turn();await turn();verify(await layout());
    await k.insertText('清晨');
    assert.ok(await p.evaluate(text=>state.text==='清晨'+text,text));
    await k.press('Meta+z');await p.waitForFunction(()=>!dirty&&pageEdits.size===0);
    assert.ok(await p.evaluate(text=>state.text===text,text));
  }
});
console.log('Mac first screen has no layout gaps, prefetch grows on scroll and keeps the field across resize');
