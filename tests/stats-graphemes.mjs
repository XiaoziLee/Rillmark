import {test} from './browser.mjs';
import assert from 'node:assert/strict';

const family='👨‍👩‍👧‍👦',accent='e\u0301';
const fmt=n=>n.toLocaleString('zh-CN');
await test(async(p,k,f,q)=>{
  const text='\ufeff'+family+accent+'\r\n[甲](https://example.org) **乙** \x60x\x60';
  await p.evaluate(text=>webOpen(new File([text],'字符.md')),text);
  const plain=text.slice(1).replace('\r\n','\n');
  const count=Array.from(new Intl.Segmenter().segment(plain)).length;
  await q('#count').click();
  const summary=await q('#stats-summary').textContent();
  assert.ok(summary.includes([...plain].length+' 个源码字符 · 2 行'));
  assert.ok(summary.includes(count+' 个源码字素簇 · 7 个正文字素簇'));
  assert.ok(summary.includes(Buffer.byteLength(text)+' 字节'));
  assert.equal(await q('#stats-panel').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  await q('#stats-indicator').selectOption('graphemes');
  await k.press('Escape');
  await p.waitForFunction(count=>document.querySelector('#count').textContent===count+' 个源码字素簇',count);
  await q('#paper p').first().click();
  await f.evaluate((field,end)=>field.setSelectionRange(0,end),family.length+accent.length);
  await p.waitForFunction(()=>document.querySelector('#count').textContent==='选中 2 个源码字素簇');
  assert.match(await q('#count').getAttribute('title'),/9 个源码字符/);
},{width:360,height:700});

await test(async(p,k,f,q)=>{
  const prefix='a'.repeat(65536-3-4);
  const fill='x'.repeat(2*1024*1024);
  const source='\ufeff'+prefix+family+fill+accent+'\r\n';
  await p.evaluate(text=>webOpen(new File([text],'跨页字素.md')),source);
  const scan=async inserted=>{
    await q('#count').click();
    await q('#stats-scan').click();
    await q('#stats-scan').waitFor({state:'hidden'});
    const summary=await q('#stats-summary').textContent();
    const units=prefix.length+fill.length;
    assert.ok(summary.includes(fmt(units+3+Number(!!inserted))+' 个源码字素簇'));
    assert.ok(summary.includes(fmt(units+10+[...inserted].length)+' 个源码字符 · 2 行'));
    assert.ok(summary.includes(fmt(Buffer.byteLength(source+inserted))+' 字节'));
    await k.press('Escape');
  };
  await scan('');
  await k.press('Control+Home');await f.waitFor();
  await k.insertText('👩🏽‍💻');
  await scan('👩🏽‍💻');
});
console.log('distinct byte, scalar and grapheme statistics with CRLF, links, code, selections and edited page seams');
