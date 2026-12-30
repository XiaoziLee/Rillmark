import assert from 'node:assert/strict';
import {test} from './browser.mjs';

for(const large of [false,true])await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;
    window.ipc={postMessage:async raw=>{
      const {op,id,documentId,first,count}=JSON.parse(raw);
      if(op==='readWindow')rillNative({type:'windowData',id,documentId,
        pages:await readWebPages(browserFile,first,count)});
      if(op==='readIndex'){
        if(window.holdIndex){
          holdIndex=false;
          await new Promise(resolve=>window.resumeIndex=resolve);
        }
        let cursor,context;
        for(let i=0;i<=first;i+=4){
          const pages=await readWebPages(browserFile,i,Math.min(4,first+1-i));
          const result=call({op:'scanContext',cursor,pages});
          cursor=result.cursor;context=result.pages.at(-1);
        }
        rillNative({type:'indexData',id,documentId,pages:[context]});
      }
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const lead='🌙 早晨[^河]和黄昏[^河] **微光** $x^2$。';
  const prefix='~~~\r\n[^河]: 例子\r\n~~~\r\n\r\n';
  const last='[^河]: **晚霞** 与 🌙';
  const gap='慢慢走。\r\n\r\n'.repeat(large?26000:4200);
  const source='\ufeff'+lead+'\r\n\r\n'+prefix+gap+last+(large?'\n\n尾声'.repeat(260000):'');
  await p.evaluate(async source=>{
    state.inline=true;
    browserFile=new File([source],'River.md');
    const info=browserFile.size>LIMIT?await readWebPage(browserFile,0):{name:browserFile.name,text:source};
    rillNative({type:'opened',documentId:32,...info});
    window.visited=[];
    if(state.large){
      window.holdIndex=true;
      const read=flow.store.fetch;
      flow.store.fetch=(page,count)=>{visited.push([page,count]);return read(page,count)};
    }
  },source);
  assert.deepEqual(await p.evaluate(()=>[state.dense,state.large]),[!large,large]);
  const refs=q('#paper span.footnote-ref'),live=q('.inline-sheet sup.mac-note');
  await refs.last().click();
  const at=await f.evaluate(el=>el.selectionStart);
  assert.ok([lead.lastIndexOf('河'),lead.lastIndexOf('河')+1].includes(at));
  assert.equal(await f.inputValue(),lead);
  assert.equal(await q('.inline-sheet msup').count(),1);
  await k.insertText('湾');
  assert.equal(await f.inputValue(),lead.slice(0,at)+'湾'+lead.slice(at));
  await k.press('Meta+z');
  await p.waitForFunction(()=>active?.field&&!flow.reading&&!dirty);
  assert.equal(await f.inputValue(),lead);
  assert.deepEqual(await p.evaluate(()=>Array.from(pageEdits.keys())),[]);
  await live.first().hover();
  await p.evaluate(()=>scrollPane.dispatchEvent(new Event('scroll')));
  await p.waitForFunction(()=>document.querySelector('#footnote-preview')?.textContent.includes('晚霞 与 🌙'));
  assert.deepEqual(await live.first().textContent(),'河');
  await live.first().click({modifiers:['Meta']});
  if(large){
    await p.waitForFunction(()=>window.resumeIndex&&paper.hasAttribute('data-context-pending'));
    await p.evaluate(()=>{resumeIndex();window.resumeIndex=null});
  }
  await p.waitForFunction(()=>document.activeElement.matches('aside.footnote'));
  const def=q('aside.footnote');
  if(large){
    const visited=await p.evaluate(()=>window.visited);
    assert.ok(visited.length&&visited.every(([i,n])=>i+n<15),JSON.stringify(visited));
  }
  await def.getByRole('button',{name:/第 2 处引用/}).click();
  await p.waitForFunction(()=>document.activeElement.matches('.footnote-ref'));
  assert.ok(await refs.last().evaluate(e=>e===document.activeElement));
  assert.equal(await p.evaluate(()=>state.caret),lead.lastIndexOf('[^'));
  assert.deepEqual(await refs.allTextContents(),['河','河']);
  await refs.first().press('Enter');
  await p.waitForFunction(()=>document.activeElement.matches('aside.footnote'));
  assert.equal(await p.evaluate(()=>dirty),false);
  await def.locator('strong').click();
  const back=q('.inline-sheet .footnote-returns button');
  assert.deepEqual((await back.allTextContents()).slice(0,2),['↩1','↩2']);
  await f.fill('[^河]: **潮** 与 🌙');
  assert.deepEqual((await back.allTextContents()).slice(0,2),['↩1','↩2']);
  await back.nth(1).click();
  await p.waitForFunction(()=>document.activeElement.matches('.footnote-ref'));
  assert.ok(await refs.last().evaluate(e=>e===document.activeElement));
  assert.equal(await p.evaluate(()=>state.caret),lead.lastIndexOf('[^'));
  assert.equal(await p.evaluate(()=>dirty),true);
  await refs.first().hover();
  await p.waitForFunction(()=>document.querySelector('#footnote-preview')?.textContent.includes('潮 与 🌙'));
  await k.press('Meta+z');
  await p.waitForFunction(()=>active?.field&&!flow.reading&&!dirty);
  assert.equal(await f.inputValue(),last);
  assert.deepEqual(await p.evaluate(()=>Array.from(pageEdits.keys())),[]);
  if(large){
    // A late completion must not take focus after the writer cancels.
    await p.evaluate(async()=>{
      const info=await readWebPage(browserFile,0);
      rillNative({type:'opened',documentId:33,...info});
      window.holdIndex=true;
    });
    await refs.first().press('Enter');
    await p.waitForFunction(()=>window.resumeIndex&&paper.hasAttribute('data-context-pending'));
    await k.press('Escape');
    await p.evaluate(()=>resumeIndex());
    await def.waitFor();
    assert.ok(!await def.evaluate(e=>e===document.activeElement));
    assert.equal(await p.evaluate(()=>dirty),false);

    await p.evaluate(async()=>{
      browserFile=new File(['星河[^远]\n\n',('x'.repeat(4092)+'\r\n\r\n').repeat(400),
        '[^远]: 到达\n\n','z'.repeat(1000000)],'Distant.md');
      rillNative({type:'opened',documentId:34,...await readWebPage(browserFile,0)});
      visited=[];
      const read=flow.store.fetch;
      flow.store.fetch=(page,count)=>{visited.push([page,count]);return read(page,count)};
    });
    await refs.first().hover();
    await p.waitForFunction(()=>document.querySelector('#footnote-preview')?.textContent.includes('继续查找'));
    const reads=await p.evaluate(()=>window.visited);
    assert.deepEqual(reads,Array.from({length:16},(_,i)=>[i,1]));
    await refs.first().click({modifiers:['Meta']});
    await p.waitForFunction(()=>document.activeElement.matches('aside.footnote'));
    assert.ok((await def.textContent()).includes('到达'));
    assert.equal(await p.evaluate(()=>visited.filter(([page])=>page===0).length),1);
    assert.equal(await p.evaluate(()=>dirty),false);
  }
});
console.log('Mac footnotes edit locally, preview distant definitions and return to the exact repeated occurrence in dense and paged documents');
