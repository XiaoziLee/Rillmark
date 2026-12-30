import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// Keep one editor open across every transition. Reopening a fixture
// between commands masks keys that are still going to the last table cell.
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(()=>rillNative({type:'opened',text:'',documentId:101,name:'Motion.md'}));
  await f.focus();
  const body=()=>p.evaluate(()=>serialized());
  const prose="**车速** 与 $s'(t)$。";
  const heading='### 轨迹\n\n> 方向\n\n'+prose+'\n\n';
  const table='| t | v |\n| --- | --- |\n| 2 | 4 |\n|  |  |';
  const tex="s'(t)=\\frac{1}{2}t^2";
  const picture='![小车](./missing.png "图一")';
  await k.type('### ');await q('.mac-heading-draft').waitFor();
  await k.insertText('轨迹');await k.press('Enter');
  await k.type('> ');await q('.mac-structured blockquote').waitFor();
  await k.insertText('方向');await k.press('Enter');await k.press('Enter');
  await k.insertText(prose);await k.press('Enter');
  assert.equal(await body(),heading);
  await k.type('|t|v|');await k.press('Enter');
  const cell=q('.grid-editor input:focus');
  assert.equal(await cell.getAttribute('data-row'),'1');
  await k.type('2');await k.press('Tab');await k.type('4');await k.press('Tab');
  assert.equal(await cell.getAttribute('data-row'),'2');
  assert.equal(await body(),heading+table);
  await k.press('ArrowDown');
  assert.equal(await cell.count(),0);
  assert.equal(await body(),heading+table);
  await k.type('$$');await k.press('Enter');
  assert.equal(await f.inputValue(),'$$\n\n$$');
  await k.insertText(tex);await q('.equation-preview mfrac').waitFor();
  await k.press('Meta+Enter');
  assert.equal(await f.inputValue(),'');
  await k.insertText(picture);await k.press('Enter');
  const expected=heading+table+'\n\n$$\n'+tex+'\n$$\n\n'+picture+'\n\n';
  assert.equal(await body(),expected);
  await k.press('Meta+/');assert.equal(await f.inputValue(),expected);
  await k.press('Meta+/');
  for(const [selector,count] of [['h3',1],['blockquote',1],['table tr',3],['math',2],['mfrac',1]])
    assert.equal(await q('#paper '+selector).count(),count);
  await q('#paper p .rm-prime').first().click();
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),"s'(t)");
  await k.insertText('v(t)');await k.press('Meta+z');assert.equal(await body(),expected);
  await k.press('Meta+Shift+z');await k.press('Meta+s');
  assert.equal(await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1).text),expected.replace("s'(t)",'v(t)'));
});
console.log('One Mac note from typed heading, quote and table through Down, display math, picture, source view, undo, redo and save');
