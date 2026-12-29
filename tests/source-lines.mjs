import {test} from './browser.mjs';
import {startPreedit} from './helpers/preedit.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const original='\ufeff# 标题\r\n\r\n第一段\r短句\n\n'+('中文 abcdefg 甲乙 '.repeat(5))+'\r\n🌏结尾\r\n';
  const plain=original.slice(1).replace(/\r\n?/g,'\n');
  await p.evaluate(text=>loadFile({name:'行号.md',text}),original);
  assert.equal(await q('#source-lines').count(),0);
  await k.press('Control+/');
  const labels=q('#source-lines span');
  await p.waitForFunction(()=>document.querySelectorAll('#source-lines span').length===8);
  assert.deepEqual(await labels.allTextContents(),['1','2','3','4','5','6','7','8']);
  assert.equal(await f.inputValue(),plain);
  assert.ok(await p.evaluate(()=>!dirty&&!paper.querySelector('#source-lines')));
  const check=async()=>{
    const diff=await p.evaluate(()=>{
      const field=active.field,top=field.getBoundingClientRect().top;
      const height=parseFloat(getComputedStyle(field).lineHeight);
      const items=[...document.querySelectorAll('#source-lines span')];
      const ys=items.map(node=>(node.getBoundingClientRect().top-top)/height);
      return {ys,within:items.every(node=>node.getBoundingClientRect().left>=0&&
        node.getBoundingClientRect().right<field.getBoundingClientRect().left)};
    });
    assert.ok(diff.within);
    for(let i=0;i<=5;i++)assert.ok(Math.abs(diff.ys[i]-i)<.15,JSON.stringify(diff.ys));
    assert.ok(diff.ys[6]>diff.ys[5]+1.5&&Math.abs(diff.ys[7]-diff.ys[6]-1)<.15,JSON.stringify(diff.ys));
  };
  await check();
  const pos=plain.indexOf('第一段');
  await f.evaluate((field,pos)=>{field.focus();field.setSelectionRange(pos,pos+3,'backward')},pos);
  await p.waitForFunction(()=>document.querySelector('#source-lines .current')?.textContent==='3');
  assert.deepEqual(await f.evaluate(n=>[n.selectionStart,n.selectionEnd,n.selectionDirection]),[pos,pos+3,'backward']);
  const {compose,commit}=await startPreedit(p);
  await compose('zhong');
  await p.waitForFunction(()=>document.querySelector('#source-lines').hidden);
  await commit('中');
  await p.waitForFunction(()=>!document.querySelector('#source-lines').hidden);
  assert.equal(await f.inputValue(),plain.replace('第一段','中'));
  await k.press('Enter');
  await p.waitForFunction(()=>document.querySelectorAll('#source-lines span').length===9);
  await k.press('Control+z');await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&document.querySelectorAll('#source-lines span').length===8);
  assert.equal(await p.evaluate(()=>serialized()),original);
  await check();
  await k.press('Control+/');
  assert.equal(await q('#source-lines').count(),0);
  assert.ok(await p.evaluate(()=>!paper.classList.contains('numbered-source')));
},{width:382,height:800});

await test(async(p,k,f,q)=>{
  const n=32000;
  await p.evaluate(n=>loadFile({name:'内部滚动.md',text:'普通行\n'.repeat(n)+'最后'}),n);
  await k.press('Control+/');
  await q('#source-lines span').first().waitFor();
  await f.evaluate(field=>{field.scrollTop=field.scrollHeight});
  await p.waitForFunction(n=>document.querySelector('#source-lines span:last-child')?.textContent===String(n+1),n);
  const rows=await q('#source-lines span').allTextContents();
  assert.ok(rows.length>5&&rows.length<48);
  assert.equal(Number(rows[0]),n+2-rows.length);
  assert.ok(await p.evaluate(()=>!dirty&&document.activeElement===active.field));
  await p.evaluate(()=>loadFile({name:'新稿.md',text:'新稿'}));
  assert.equal(await q('#source-lines').count(),0);
});
console.log('Source numbers track physical lines, soft wraps, inner scrolling, IME, undo and original endings');
