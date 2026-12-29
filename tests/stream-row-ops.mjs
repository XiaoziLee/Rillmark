import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

const line=(s,ending='\r\n')=>s.padEnd(64-ending.length,' ')+ending;
const header=line('| ID | Value | Tail |')+line('| --- | :---: | ---: |');
const row=i=>line('| r'+i+' | v'+i+' | t'+i+' |',i%7===0?'\n':'\r\n');
const source=header+Array.from({length:35000},(_,i)=>row(i)).join('').trimEnd();
async function exact(p,q,expected){
  await p.keyboard.press('Escape');
  const ready=p.waitForEvent('download');
  await q('#save').click();
  const actual=await readFile(await (await ready).path());
  assert.ok(actual.equals(Buffer.from(expected)),'only targeted rows may change');
}
async function setup(p){
  await p.evaluate(async text=>{
    await webOpen(new File([text],'超长表格.md'));
    window.focusRow=(i,col=1)=>{
      const at=i==null?0:state.text.indexOf('| r'+i+' |');
      if(at<0)throw Error('row not in window');
      draw(at+2,at+2,{fragmentRow:at,col,still:true});
    };
  },source);
}

await test(async(p,k,f,q)=>{
  await setup(p);
  const input=q('.table-fragment input:focus');
  await p.evaluate(()=>focusRow(null));
  await k.press('Control+Shift+Backspace');
  assert.ok(await p.evaluate(()=>!dirty));
  await k.press('Shift+F10');
  assert.equal(await q('.grid-menu button:disabled').count(),4);
  await q('.grid-menu').getByText('在下方插入行').click();
  assert.equal(await input.inputValue(),'');
  assert.ok(await p.evaluate(()=>state.text.startsWith('| ID')&&state.text.split('\n')[2]==='|  |  |  |'));
  await k.press('Control+z');await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  await p.evaluate(()=>focusRow(62));
  await input.evaluate(el=>{
    for(const opts of [{repeat:true},{isComposing:true},{keyCode:229}]){
      el.dispatchEvent(new KeyboardEvent('keydown',{key:'Backspace',ctrlKey:true,
        shiftKey:true,bubbles:true,cancelable:true,...opts}));
    }
  });
  assert.ok(await p.evaluate(()=>!dirty&&!pageEdits.size));
  await input.click({button:'right'});
  await q('.grid-menu').getByText('在上方插入行').click();
  assert.equal(await input.inputValue(),'');
  await input.fill('甲|🌏');
  await k.press('Enter');
  assert.equal(await input.inputValue(),'v62');
  await k.press('Control+Shift+Backspace');
  assert.ok(await p.evaluate(()=>!state.text.includes('| r62 |')));
  await k.press('Control+z');await p.waitForFunction(()=>state.text.includes('| r62 |'));
  await k.press('Control+y');await p.waitForFunction(()=>!state.text.includes('| r62 |'));
  await exact(p,q,source.replace(row(62),'|  | 甲\\|🌏 |  |\r\n'));
});
await test(async(p,k,f,q)=>{
  await setup(p);
  const input=q('.table-fragment input:focus');
  await p.evaluate(async()=>{
    await flow.jump({page:1,offset:0},undefined,false);focusRow(1021,2);
  });
  assert.equal(await input.inputValue(),'t1021');
  await k.press('Control+Enter');
  assert.equal(await input.inputValue(),'');
  await input.fill('跨页');
  await k.press('Enter');
  await p.waitForFunction(()=>document.activeElement.value==='t1022');
  await k.press('Shift+Enter');
  await p.waitForFunction(()=>document.activeElement.value==='跨页');
  await k.press('Control+Shift+Backspace');
  assert.ok(await p.evaluate(()=>!state.text.includes('跨页')));
  await p.evaluate(async()=>{
    await flow.jump({page:flow.store.total-1,offset:20},undefined,false);
  });
  await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending'));
  await p.evaluate(()=>focusRow(34999,0));
  await k.press('Control+Shift+Backspace');
  await p.waitForFunction(()=>!state.text.includes('r34999'));
  await exact(p,q,source.slice(0,source.lastIndexOf('\r\n')));
});
await test(async(p,k,f,q)=>{
  await setup(p);
  const input=q('.table-fragment input:focus');
  await p.evaluate(()=>focusRow(0));
  await k.press('Control+Alt+ArrowUp');
  assert.equal(await input.inputValue(),'v0');
  assert.ok(await p.evaluate(()=>!dirty));
  await p.evaluate(()=>focusRow(1021));
  await input.evaluate(el=>el.setSelectionRange(1,4,'backward'));
  await k.press('Control+Alt+ArrowDown');
  const moved=()=>p.waitForFunction(()=>state.text.indexOf('r1022')>=0&&
    state.text.indexOf('r1022')<state.text.indexOf('r1021')&&dirty);
  await moved();
  assert.deepEqual(await input.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd,el.selectionDirection]),
    ['v1021',1,4,'backward']);
  await k.press('Shift+F10');
  await q('.grid-menu').getByText('上移当前行').click();
  await p.waitForFunction(()=>state.text.indexOf('r1021')<state.text.indexOf('r1022'));
  assert.equal(await input.inputValue(),'v1021');
  await k.press('Control+z');await moved();
  await k.press('Control+z');await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  await k.press('Control+y');await moved();
  const next=row(1022).slice(0,-1)+'\r\n'+row(1021).slice(0,-2)+'\n';
  await exact(p,q,source.replace(row(1021)+row(1022),next));
});
await test(async(p,k,f,q)=>{
  await setup(p);
  await p.evaluate(()=>{
    focusRow(1021);
    const original=flow.store.fetch,hold=new Promise(resolve=>window.releaseRow=resolve);
    flow.store.fetch=async(...args)=>{
      window.readingRow=true;
      await hold;
      try{return await original(...args)}finally{window.readingRow=false}
    };
  });
  await k.press('Control+Alt+ArrowDown');
  await p.waitForFunction(()=>window.readingRow);
  const input=q('.table-fragment input:focus');
  await input.fill('读取中继续输入');
  await p.evaluate(()=>releaseRow());
  await p.waitForFunction(()=>!window.readingRow);
  assert.equal(await input.inputValue(),'读取中继续输入');
  await exact(p,q,source.replace('v1021','读取中继续输入'));
});
console.log('physical table rows preserve alignments, mixed EOLs and EOF through insert, move, delete, undo, redo and save');
