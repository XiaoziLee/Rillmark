import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const header='| Index | Moon | Text | A | B | C | D | Result |\r\n| --- | --- | --- | --- | --- | --- | --- | --- |\r\n';
  const row=i=>'| '+i+' | 甲\\|乙 | **重点** 和 *重点* | a | b | c | $x^2$ | 👩🏽‍💻试验 |';
  const text='\ufeff'+header+Array.from({length:620},(_,i)=>row(i)).join('\r\n')+'\r\n\r\n'+'Memo.\r\n\r\n'.repeat(4100);
  await p.evaluate(text=>{state.inline=true;loadFile({name:'Rows.md',text})},text);
  const focus=q('.table-fragment input:focus');
  const target=(i,col)=>q('.table-fragment tbody tr').nth(i).locator('td').nth(col);
  const click=async(i,col,tag,at,expected)=>{
    const td=target(i,col);
    const el=tag?td.locator(tag):td;
    await el.scrollIntoViewIfNeeded();
    const [x,y,top,left]=await el.evaluate((el,at)=>{
      const r=new Range(),td=el.closest('td');
      r.setStart(el.firstChild,at);r.setEnd(el.firstChild,at+1);
      const rect=r.getBoundingClientRect();
      return [rect.left+1,rect.top+rect.height/2,td.getBoundingClientRect().top,td.closest('.table').scrollLeft];
    },at);
    await p.mouse.click(x,y);
    const actual=await focus.evaluate(el=>[
      el.closest('tr').cells[0].textContent,+el.dataset.col,el.selectionStart,el.selectionEnd,
      el.closest('td').getBoundingClientRect().top,el.closest('.table').scrollLeft]);
    assert.deepEqual(actual.slice(0,4),[String(i),col,expected,expected]);
    assert.ok(Math.abs(top-actual[4])<2,JSON.stringify([top,actual]));
    assert.ok(Math.abs(left-actual[5])<2,JSON.stringify([left,actual]));
    assert.ok(await p.evaluate(text=>!dirty&&serialized()===text,text));
  };
  await click(2,1,null,2,2);
  await click(3,2,'strong',1,3);
  await click(4,2,'em',1,'**重点** 和 *重'.length);
  await k.insertText('乙');
  const edited=text.replace(row(4),row(4).replace('*重点* |','*重乙点* |'));
  assert.ok(await p.evaluate(value=>serialized()===value,edited));
  await k.press('Meta+z');await k.press('Escape');
  await click(4,7,null,'👩🏽‍💻'.length,'👩🏽‍💻'.length);
  await k.press('Escape');
  await target(3,6).locator('msup').click();
  assert.deepEqual(await focus.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd]),['$x^2$',1,4]);
  await k.press('ArrowRight');assert.deepEqual(await focus.evaluate(el=>[el.value,el.selectionStart]),['$x^2$',4]);
  await k.insertText('+1');
  const formula=text.replace(row(3),()=>row(3).replace('$x^2$','$x^2+1$'));
  assert.ok(await p.evaluate(value=>serialized()===value,formula));
  await k.press('Meta+z');assert.ok(await p.evaluate(value=>serialized()===value,text));
},{width:690,height:540});
console.log('Mac long table clicks retain the clicked glyph, escaped pipe, repeated emphasis and horizontal pan');
