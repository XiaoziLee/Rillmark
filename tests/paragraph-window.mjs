import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  // Both ends of each block lie outside the three-page window. The focus
  // and undo address must stay in page coordinates across the remote edit.
  for(const kind of ['code','table','math']){
    const origin={page:4,offset:340};
    const begin=performance.now();
    await p.evaluate(async({kind,origin})=>{
      const rows=kind==='table'?'|甲|乙|\r\n|---|---|\n'+'|一|二|\r\n'.repeat(44000):
        kind==='math'?'$$\n'+'x+y+\n'.repeat(96000)+'x\n$$\r\n':
          '~~~rust\n'+'let x=1;\r\n'.repeat(48000)+'~~~\r\n';
      await webOpen(new File(['\ufeff# 开始\r\n\r\n',rows,'\n# 原有末段\n\n','正文\n\n'.repeat(300000)],kind+'.md'));
      await flow.jump(origin);
    },{kind,origin});
    const waiting=performance.now();
    await p.waitForFunction(()=>!flow.reading&&!paper.hasAttribute('data-context-pending'));
    if(process.env.RILLMARK_WINDOW_TIMING){
      const ready=performance.now();
      console.log(JSON.stringify({kind,openAndJumpMs:Math.round(ready-begin),contextWaitMs:Math.round(ready-waiting)}));
    }
    for(const side of ['before','after']){
      await p.evaluate(side=>executeEditorCommand('insert-'+side),side);
      const check=await p.evaluate(()=>({
        empty:active?.field?.value===''&&document.activeElement===active.field,
        changed:pageEdits.size,notice:document.querySelector('#toast').textContent
      }));
      assert.ok(check.empty&&check.changed===1,JSON.stringify({kind,side,...check}));
      await k.insertText('新段');
      const {page,kept,separate}=await p.evaluate(()=>{
        const [part]=pageEdits.values();
        const next=part.text.replace(/\r\n/g,'\n');
        const kept=part.text.replace(/新段(?:\r?\n){2}/,'')===part.original||
          part.text.replace(/(?:\r?\n){2}新段/,'')===part.original;
        return {page:part.page,kept,
          separate:next.includes('\n\n新段\n\n')};
      });
      assert.equal(kept,true);
      assert.equal(separate,true);
      assert.ok(side==='before'?page===0:page>5);
      await k.press('Control+z');
      await p.waitForFunction(()=>active?.field?.value===''&&!flow.reading);
      await k.press('Control+z');
      await p.waitForFunction(()=>!dirty&&!pageEdits.size&&!flow.reading);
      assert.deepEqual(await p.evaluate(()=>flow.cursor()),origin);
    }
  }
});

await test(async(p,k,f,q)=>{
  // A real virtual cell has no paragraph textarea. Leave its unsaved
  // source in place while inserting after the last row several pages away.
  await p.evaluate(async()=>{
    const table='|甲|乙|\r\n|---|---|\n'+'|一|二|\r\n'.repeat(44000);
    await webOpen(new File([table,'\n# 保留\n\n','正文\n\n'.repeat(300000)],'单元格.md'));
    await flow.jump({page:3,offset:300},undefined,false);
  });
  await q('.table-fragment td').first().click();
  await q('.table-fragment input:focus').fill('用户改动');
  await p.waitForFunction(()=>!flow.reading);
  const original=await p.evaluate(()=>[...pageEdits]);
  assert.ok(original.some(([,edit])=>edit.text.includes('用户改动')));
  await p.evaluate(()=>executeEditorCommand('insert-after'));
  assert.equal(await f.inputValue(),'');
  await k.insertText('表后');
  assert.ok(await p.evaluate(()=>[...pageEdits.values()].some(edit=>
    edit.text.replace(/\r\n/g,'\n').includes('|一|二|\n\n表后\n\n# 保留'))));
  await k.press('Control+z');
  await p.waitForFunction(()=>active?.field?.value===''&&!flow.reading);
  await k.press('Control+z');
  await p.waitForFunction(()=>!flow.reading&&pageEdits.size===1);
  assert.deepEqual(await p.evaluate(()=>[...pageEdits]),original);
});

await test(async(p,k,f,q)=>{
  await p.evaluate(async()=>{
    await webOpen(new File(['~~~\n','x'.repeat(2250000),'\n~~~\n\n后记'],'超长.md'));
    await flow.jump({page:0,offset:5});
  });
  await p.evaluate(()=>executeEditorCommand('insert-after'));
  assert.equal(await p.evaluate(()=>dirty||pageEdits.size),0);
  assert.match(await q('#toast').textContent(),/末尾/);
  const untouched=await p.evaluate(async()=>{
    const store=flow.store,read=store.fetch;
    let release,signal;
    const waiting=new Promise(resolve=>{signal=resolve});
    store.fetch=async(...args)=>{
      const promise=new Promise(resolve=>{release=resolve});
      signal();await promise;return read(...args);
    };
    const task=insertAdjacentParagraph(false);
    await Promise.race([waiting,task.then(()=>{throw Error('预期出现异步读取')})]);
    store.fetch=read;
    const f=active.field;
    f.setRangeText('用户刚输入',1,1,'end');
    f.dispatchEvent(new Event('input',{bubbles:true}));
    const text=state.text;
    release();await task;
    return text===state.text&&text.includes('用户刚输入')&&f===active.field;
  });
  assert.ok(untouched);
});
