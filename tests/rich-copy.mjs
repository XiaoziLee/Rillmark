import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
await test(async(p,k,f,q)=>{
  const input='**中文** *斜体* 🪐 [地址](https://example.invalid "文档") `{\\field}`';
  const prepare=async()=>{
    await f.fill(input);await f.selectText();
    await p.evaluate(()=>{
      window.copySample=()=>{
        const e=new ClipboardEvent('copy',{clipboardData:new DataTransfer(),bubbles:true,cancelable:true});
        const data=e.clipboardData;
        document.activeElement.dispatchEvent(e);
        window.sample=Object.fromEntries(data.types.map(type=>[type,data.getData(type)]));
        return window.sample;
      };
      document.execCommand=()=>!!copySample();
    });
  };
  await prepare();
  const formats=await p.evaluate(()=>copySample());
  assert.equal(formats['text/plain'],input);
  assert.equal(formats['text/markdown'],input);
  assert.ok(formats['text/html'].includes('<strong>中文</strong>'));
  assert.ok(formats['text/rtf'].startsWith('{\\rtf1'));
  if(process.platform==='darwin'){
    const result=spawnSync('/usr/bin/textutil',['-convert','txt','-format','rtf','-stdin','-stdout'],
      {input:formats['text/rtf'],encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);
    assert.equal(result.stdout.trim(),'中文 斜体 🪐 地址 {\\field}');
  }
  await q('#selection-tools button[aria-expanded]').click();
  await q('[data-copy=unstyled]').click();
  const clean=await p.evaluate(()=>sample);
  assert.equal(clean['text/plain'],'中文 斜体 🪐 地址 {\\field}');
  assert.equal(clean['text/rtf'],undefined);
  assert.equal(clean['text/markdown'],undefined);
  assert.match(clean['text/html'],/<strong>中文<\/strong>.*href="https:\/\/example.invalid\/"/);
  assert.doesNotMatch(clean['text/html'],/data-|style=|class=/);
  await q('#view').click();await q('#clipboard-markdown').click();await k.press('Escape');
  await p.reload();await q('body[data-ready]').waitFor();await prepare();
  const plain=await p.evaluate(()=>copySample());
  assert.equal(plain['text/plain'],clean['text/plain']);
  assert.equal(plain['text/markdown'],input);
  assert.equal(plain['text/rtf'],formats['text/rtf']);
  assert.equal(await f.inputValue(),input);
});
