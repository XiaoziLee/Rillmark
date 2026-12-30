import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {mathSeek} from './helpers/mac-math-seek.mjs';

await test(async(p,k,f,q)=>{
  const text='$$x_n\\label{last}$$\n\n$$a=b$$\n\nSee $\\eqref{early}$ and $\\ref{last}$.\n\n'+
    '$$b=c\\tag{7}$$\n\n$$c=d\\tag*{A}$$\n\n';
  await mathSeek(p,q,text,3);
  await f.evaluate(el=>el.setSelectionRange(2,5,'backward'));
  const read=()=>p.evaluate(()=>{
    const sel=active.field;
    return {same:sel===initialField,focus:sel===document.activeElement,selection:[sel.selectionStart,
      sel.selectionEnd,sel.selectionDirection],source:sel.value,dirty,
      labels:[...paper.querySelectorAll('math[display=block]')].map(m=>m.textContent),
      links:[...paper.querySelectorAll('a[data-equation]')].map(a=>[a.textContent,a.getAttribute('role')]),
      text:paper.textContent};
  });
  const before=await read();
  assert.deepEqual(before.labels,['xn','a=b','b=c(7)','c=dA']);
  assert.deepEqual(before.links,[]);
  assert.ok(before.text.includes('(…)')&&!before.text.includes('??'));
  await p.evaluate(()=>releaseMath());
  await p.waitForFunction(()=>paper.querySelector('.equation-preview')?.textContent.endsWith('(3)'));
  const after=await read();
  assert.deepEqual(after.labels,['xn(3)','a=b(4)','b=c(7)','c=dA']);
  assert.deepEqual(after.links,[['(2)','link'],['3','link']]);
  for(const item of [before,after]){
    assert.ok(item.same&&item.focus&&!item.dirty);
    assert.deepEqual(item.selection,[2,5,'backward']);
    assert.equal(item.source,'$$x_n\\label{last}$$');
  }
  assert.equal(await p.evaluate(()=>state.text.endsWith(window.tail)&&pageEdits.size===0),true);
});
console.log('Mac math seeks keep explicit tags live and withhold speculative automatic numbers and reference links');
