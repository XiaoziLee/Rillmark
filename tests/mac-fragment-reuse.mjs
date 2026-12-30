import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const header='| Index | Angle | Label | A | B | C | D | Reading |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n';
  const row=i=>'| '+i+' | $x^2$ | **Moon** | a | b | c | d | 月🌙\\|光 |';
  const source=header+Array.from({length:760},(_,i)=>row(i)).join('\n')+'\n\n'+'Memo.\n\n'.repeat(4100);
  await p.evaluate(text=>{
    state.inline=true;
    loadFile({name:'Rows.md',text});
    const pos=text.indexOf('| 2 |');
    draw(pos+2,pos+2,{fragmentRow:pos,col:0});
    const table=active.node.querySelector('table');
    window.first={table,old:document.activeElement,math:table.rows[3].cells[1].querySelector('math'),
      bold:table.rows[3].cells[2].querySelector('strong'),grips:table.querySelectorAll('.grid-grip').length};
  },source);
  const cell=q('.table-fragment input:focus');
  const check=async(row,col,value)=>{
    const actual=await cell.evaluate(el=>{
      const {table,grips}=first,box=el.getBoundingClientRect(),pane=table.parentElement?.getBoundingClientRect();
      return [+el.dataset.row,+el.dataset.col,el.value,el.closest('table')===table,
        grips===table.querySelectorAll('.grid-grip').length,box.left>=pane.left-1&&box.right<=pane.right+1,dirty];
    });
    assert.deepEqual(actual,[row,col,value,true,true,true,false]);
  };
  await check(3,0,'2');
  await k.press('Tab');await check(3,1,'$x^2$');
  await k.press('Tab');await check(3,2,'**Moon**');
  await k.press('Enter');await check(4,2,'**Moon**');
  assert.ok(await p.evaluate(()=>first.math.isConnected&&first.bold.isConnected&&!first.old.isConnected));
  for(let i=0;i<5;i++)await k.press('Tab');
  await check(4,7,'月🌙|光');
  for(let i=0;i<14;i++)await k.press('ArrowDown');
  await check(18,7,'月🌙|光');
  const left=await p.evaluate(()=>first.table.parentElement.scrollLeft);
  assert.ok(left>0);
  for(let i=0;i<14;i++)await k.press('ArrowUp');
  await check(4,7,'月🌙|光');
  assert.equal(await p.evaluate(()=>first.table.parentElement.scrollLeft),left);
  // A late event from a detached input belongs to its original row.
  await p.evaluate(()=>{
    first.old.value='late';first.old.dispatchEvent(new InputEvent('input',{bubbles:true}));
  });
  assert.ok(await p.evaluate(text=>!dirty&&serialized()===text,source));
  await k.press('ArrowDown');await k.insertText('新');
  await k.press('ArrowUp');
  const edited=source.replace(row(4),row(4).replace('月','新月'));
  assert.ok(await p.evaluate(text=>dirty&&serialized()===text&&!first.table.isConnected,edited));
  await k.press('ArrowDown');assert.equal(await cell.inputValue(),'新月🌙|光');
  await k.press('Meta+z');assert.equal(await cell.inputValue(),'月🌙|光');
  assert.ok(await p.evaluate(text=>!dirty&&serialized()===text,source));
},{width:695,height:514});
console.log('Mac cell navigation reuses MathML, emphasis, pan and drag handles, with separate inputs for late events');
