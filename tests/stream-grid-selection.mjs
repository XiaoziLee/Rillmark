import assert from 'node:assert/strict';
import {test} from './browser.mjs';

async function fixture(p){
  await p.evaluate(async()=>{
    const line=s=>s.padEnd(63,' ')+'\n';
    const heading=line('| ID | Value | Tail |')+line('| --- | --- | --- |');
    const table=Array.from({length:35000},(_,i)=>line('| r'+i+' | v'+i+' | t'+i+' |')).join('');
    await webOpen(new File([heading+table+'\n'+heading+table],'matrix.md'));
    window.atRow=async i=>{
      const at=64*(2+i);
      await flow.jump({page:Math.floor(at/PAGE),offset:at%PAGE},undefined,false);
      const end=performance.now()+2400;
      while(paper.hasAttribute('data-context-pending')&&performance.now()<end)
        await new Promise(resolve=>requestAnimationFrame(resolve));
      const row=state.text.indexOf('| r'+i+' |');
      if(row<0)throw Error('row outside of loaded projection');
      draw(row+2,row+2,{fragmentRow:row,col:1,still:true});
      active.fragmentCell.input.scrollIntoView({block:'center'});
    };
  });
}
async function clipboard(p){
  return p.evaluate(()=>{
    const event=new ClipboardEvent('copy',{
      clipboardData:new DataTransfer(),bubbles:true,cancelable:true
    });
    document.activeElement.dispatchEvent(event);
    return {text:event.clipboardData.getData('text/plain'),html:event.clipboardData.getData('text/html')};
  });
}
async function drag(p,k,start,end){
  const a=await start.boundingBox(),b=await end.boundingBox();
  await k.down('Alt');
  await p.mouse.move(a.x+a.width/2,a.y+a.height/2);
  await p.mouse.down();
  await p.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:5});
  await p.mouse.up();
  await k.up('Alt');
}

await test(async(p,k,f,q)=>{
  await fixture(p);
  await p.evaluate(()=>atRow(1021));
  assert.equal(await p.evaluate(()=>flow.store.pieces.length),1);
  await k.press('Alt+Shift+ArrowDown');
  await p.waitForFunction(()=>paper.querySelectorAll('[aria-selected]').length===2);
  assert.equal((await clipboard(p)).text,'v1021\nv1022');
  await k.press('Escape');
  await p.waitForFunction(()=>document.activeElement.value==='v1021');
  await k.press('Enter');
  await p.waitForFunction(()=>document.activeElement.value==='v1022');
  assert.ok(await p.evaluate(()=>!dirty&&!pageEdits.size&&flow.store.pieces.length<=3));
});
await test(async(p,k,f,q)=>{
  await fixture(p);
  await p.evaluate(async()=>{
    await atRow(1021);
    const fetch=flow.store.fetch,wait=new Promise(resolve=>window.releaseGrid=resolve);
    flow.store.fetch=async(...args)=>{window.readingGrid=true;await wait;return fetch(...args)};
  });
  await k.press('Alt+Shift+ArrowDown');
  await p.waitForFunction(()=>window.readingGrid);
  assert.equal((await clipboard(p)).text,'','a pending request must not copy a partial rectangle');
  await k.press('Escape');
  await p.evaluate(()=>releaseGrid());
  await p.waitForTimeout(100);
  assert.equal(await q('#stream-grid-selection').count(),0);
  assert.equal(await q('input:focus').inputValue(),'v1021');
  assert.ok(await p.evaluate(()=>!dirty&&!pageEdits.size));
});
await test(async(p,k,f,q)=>{
  await fixture(p);
  const chosen=q('#paper .table-fragment [aria-selected=true]');
  const input=q('#paper .table-fragment input');
  await p.evaluate(()=>atRow(61));
  await k.press('Alt+Shift+ArrowDown');await k.press('Shift+ArrowLeft');
  assert.equal(await chosen.count(),4);
  assert.equal(await q('#paper [data-repeated] [aria-selected]').count(),0);
  assert.equal((await clipboard(p)).text,'r61\tv61\nr62\tv62');
  await k.press('Escape');
  assert.equal(await chosen.count(),0);
  assert.ok(await input.evaluate(el=>el===document.activeElement));
  await input.fill('未存🌏|<script>"');
  await k.press('Shift+F10');await q('.grid-menu').getByText('矩形选择').click();
  await k.press('Shift+ArrowDown');await k.press('Shift+ArrowRight');
  const {text,html}=await clipboard(p);
  assert.equal(text,'"未存🌏|<script>"""\tt61\nv62\tt62');
  assert.ok(!html.includes('<script>')&&html.includes('&lt;script&gt;'));
  await k.press('Escape');
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  await p.evaluate(()=>atRow(1022));
  await drag(p,k,p.getByText('t1022',{exact:true}),p.getByText('r1021',{exact:true}));
  assert.equal(await chosen.count(),6);
  assert.equal((await clipboard(p)).text,'r1021\tv1021\tt1021\nr1022\tv1022\tt1022');
  await p.getByText('r1023',{exact:true}).click({modifiers:['Shift']});
  assert.equal((await clipboard(p)).text,'r1022\tv1022\tt1022\nr1023\tv1023\tt1023');
  await p.evaluate(()=>flow.jump({page:24,offset:123},undefined,false));
  assert.equal(await q('#stream-grid-selection').count(),0);
  assert.ok(await p.evaluate(()=>!dirty&&!pageEdits.size&&!streamSelection.current));
});
await test(async(p,k,f,q)=>{
  await fixture(p);
  await q('#view').click();await q('#readonly-mode').click();
  await drag(p,k,q('thead th').first(),p.getByText('v1',{exact:true}));
  assert.equal((await clipboard(p)).text,'ID\tValue\nr0\tv0\nr1\tv1');
  await k.press('Escape');
  assert.equal(await q('#paper [aria-selected]').count(),0);
  assert.ok(await p.evaluate(()=>state.readOnly&&!dirty&&!pageEdits.size));
  await p.getByText('r0',{exact:true}).click({modifiers:['Alt']});
  const outside=await p.evaluate(async()=>{
    for(let step=0;step<12;step++){
      scrollPane.scrollTop+=4000;
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const cell=[...paper.querySelectorAll('tbody td:first-child')].find(el=>
        Number(el.textContent.slice(1))>512);
      if(cell)return cell.textContent;
    }
  });
  assert.ok(outside,'expected a mounted row beyond the rectangle budget');
  await p.getByText(outside,{exact:true}).click({modifiers:['Shift']});
  assert.equal(await q('#stream-grid-selection').count(),0);
  assert.match(await q('#toast').textContent(),/512 行/);
  assert.ok(await p.evaluate(()=>!dirty&&!pageEdits.size&&!streamSelection.current));
});
console.log('bounded long-table rectangles support reverse drag, keyboard extension, readonly and exact TSV / safe HTML copy');
