import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {setup,saved,source,rectangle} from './helpers/long-rows.mjs';

async function paste(p,text){
  await p.evaluate(text=>{
    const field=document.activeElement;
    if(field!==active?.fragmentCell?.input)throw Error('no active cell');
    const event=new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:new DataTransfer()});
    event.clipboardData.setData('text/plain',text);
    if(field.dispatchEvent(event))throw Error('multi-cell paste was not handled');
  },text);
}

await test(async(p,k,f,q)=>{
  await setup(p);
  const field=q('.table-fragment input:focus');
  await p.evaluate(()=>atData(3));
  await field.fill('保留改动');
  await p.evaluate(()=>atData(1021));
  assert.equal(await p.evaluate(()=>flow.store.pieces.length),1);
  await paste(p,'甲|乙\t"双""引"\r\n"制\t表"\t🌏\r\n');
  await p.waitForFunction(()=>pageEdits.has(1)&&state.text.includes('制\t表'));
  assert.equal(await field.inputValue(),'甲|乙');
  await k.press('Control+z');
  await p.waitForFunction(()=>!pageEdits.has(1)&&state.text.includes('v1021'));
  assert.ok(await p.evaluate(()=>dirty&&pageEdits.get(0).text.includes('保留改动')));
  await k.press('Control+y');await p.waitForFunction(()=>pageEdits.has(1)&&state.text.includes('制\t表'));
  await saved(p,q,source.replace('v3 |','保留改动 |').replace('v1021 | t1021','甲\\|乙 | 双"引').replace('v1022 | t1022','制\t表 | 🌏'));
});

await test(async(p,k,f,q)=>{
  await setup(p);
  await p.evaluate(()=>atData(null));
  await paste(p,'标题甲\t标题乙\n数据甲\t数据乙');
  await p.waitForFunction(()=>dirty&&state.text.includes('标题甲'));
  assert.ok(await p.evaluate(()=>state.text.split('\n')[1].startsWith('| --- | :---: | ---: |')));
  assert.equal(await q('.table-fragment input:focus').inputValue(),'标题甲');
  await k.press('Control+z');await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  await p.evaluate(()=>atData(4));
  for(const [text,reason] of [
    ['a\tb\tc',/足够的列/],['a\tb\nc',/行列数/],['"a\nb"\tc',/跨行/],
    ['x\n'.repeat(513),/512/],['字'.repeat(93000)+'\tx',/256 KiB/]
  ]){
    await paste(p,text);
    assert.match(await q('#toast').textContent(),reason);
    assert.ok(await p.evaluate(()=>!dirty&&!pageEdits.size));
  }
  await p.evaluate(()=>flow.jump({page:flow.store.total-1,offset:0},undefined,false));
  await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending'));
  await p.evaluate(()=>atData(34999));
  await paste(p,'a\nb');
  assert.match(await q('#toast').textContent(),/足够的数据行/);
  assert.ok(await p.evaluate(()=>!dirty&&!pageEdits.size));
  await paste(p,'a\tb');
  await p.waitForFunction(()=>dirty&&state.text.endsWith('| r34999 | a | b |'));
  await saved(p,q,source.replace('v34999 | t34999','a | b'));
});

await test(async(p,k,f,q)=>{
  await setup(p);
  await p.evaluate(()=>{
    atData(1021);
    const original=flow.store.fetch,hold=new Promise(done=>window.continueRead=done);
    flow.store.fetch=async(...args)=>{
      window.started=true;
      await hold;
      const data=await original(...args);
      window.finished=true;
      return data;
    };
  });
  await paste(p,'旧粘贴\n不可见');
  await p.waitForFunction(()=>window.started);
  await q('.table-fragment input:focus').fill('新输入');
  await p.evaluate(()=>continueRead());
  await p.waitForFunction(()=>window.finished);
  assert.ok(await p.evaluate(()=>dirty&&pageEdits.size===1&&state.text.includes('新输入')&&
    !state.text.includes('旧粘贴')&&document.activeElement.value==='新输入'));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size);
});

await test(async(p,k,f,q)=>{
  const text='\ufeff'+source.slice(0,5000*64);
  await setup(p,text);
  await p.evaluate(()=>atData(61));
  await paste(p,'A\tB\nC\tD');
  const next=text.replace('v61 | t61','A | B').replace('v62 | t62','C | D');
  assert.ok(await p.evaluate(next=>state.dense&&serialized()===next,next));
  await k.press('Control+z');
  assert.ok(await p.evaluate(text=>!dirty&&serialized()===text,text));
  await k.press('Control+y');await saved(p,q,next);
});

await test(async(p,k,f,q)=>{
  // A real heading on the next disk page has exactly as many pipes as
  // a borderless data row, but cannot become the end of a pasted range.
  const text=source.slice(0,65536)+'# 其他段落 | old | old\n\n'+source;
  await setup(p,text);
  await p.evaluate(()=>atData(1021));
  await paste(p,'x\ny');
  await q('#toast').waitFor();
  assert.ok(await p.evaluate(()=>!dirty&&!pageEdits.size&&document.activeElement.value==='v1021'));
});
await test(async(p,k,f,q)=>{
  const text='\ufeff'+source.slice(0,32767*64)+' '.repeat(46);
  await setup(p,text);
  const tsv='x'.repeat(24)+'\nx';
  await p.evaluate(()=>atData(62));
  await paste(p,tsv);
  assert.match(await q('#toast').textContent(),/超过 2 MiB/);
  await rectangle(p,k,62);
  await p.evaluate(tsv=>{
    $('#toast').textContent='';
    const e=new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:new DataTransfer()});
    e.clipboardData.setData('text/plain',tsv);
    document.activeElement.dispatchEvent(e);
  },tsv);
  assert.match(await q('#toast').textContent(),/超过 2 MiB/);
  assert.ok(await p.evaluate(text=>state.dense&&!dirty&&serialized()===text,text));
});
console.log('direct TSV paste validates unseen rows, preserves raw endings and refuses to replace a newer edit');
