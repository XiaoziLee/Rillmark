import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

// Compare complete input streams, not reconstructed Markdown. The synthetic
// paste supplies the plain Markdown clipboard payload and emulates the browser's default
// text insertion only when the editor did not consume it.
await test(async(p,k,f,q)=>{
  const url=await p.evaluate(()=>{
    const c=document.createElement('canvas');c.width=17;c.height=13;
    const ctx=c.getContext('2d');ctx.fillStyle='#b24017';ctx.fillRect(0,0,17,13);
    return c.toDataURL();
  });
  const formula='$$\n\\frac{1}{\\sqrt{2}}\n$$';
  const source=['# 试写','🦀 **说明**','![插图]('+url+')',formula,'| 名 | 值 |\n| --- | ---: |\n| 圆周 | 3.14 |','结尾'].join('\n\n');
  const bytes=Buffer.from(source);
  const read=()=>p.evaluate(()=>serialized());
  const measured=[];
  for(const input of ['open','type','paste']){
    await p.reload();await q('body[data-ready]').waitFor();
    if(input==='open'){
      const pick=p.waitForEvent('filechooser');await q('#open').click();
      await (await pick).setFiles({name:'样本.md',mimeType:'text/markdown',buffer:bytes});
      await q('#paper h1').waitFor();
    }else if(input==='type'){
      await q('#source').click();
      for(const line of source.split('\n').entries()){
        if(line[0])await k.press('Enter');
        if(line[1])await k.type(line[1]);
      }
      assert.equal(await f.inputValue(),source);
      await q('#source').click();await k.press('Escape');
    }else{
      await f.evaluate((field,text)=>{
        const data=new DataTransfer();data.setData('text/plain',text);
        const event=new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true});
        if(field.dispatchEvent(event))document.execCommand('insertText',false,text);
      },source);
      await k.press('Escape');
    }
    assert.equal(await read(),source,input);
    await q('#paper img').evaluate(img=>img.decode());
    const rendered=await p.evaluate(()=>[
      paper.querySelector('h1').textContent,paper.querySelector('strong').textContent,
      paper.querySelector('img').naturalWidth,paper.querySelector('img').naturalHeight,
      paper.querySelectorAll('math mfrac msqrt').length,
      ...[...paper.querySelectorAll('td')].map(c=>c.textContent),
      getComputedStyle(paper.querySelector('td:last-child')).textAlign
    ]);
    assert.deepEqual(rendered,['试写','说明',17,13,1,'圆周','3.14','right'],input);
    await q('#paper img').click();
    await k.press('Escape');
    await q('#paper msqrt').click();assert.equal(await f.inputValue(),formula);
    await q('.equation-done').click();
    await q('#paper td').last().click();
    assert.equal(await q('.grid-editor input:focus').inputValue(),'3.14');
    await k.press('Escape');
    await q('#source').click();
    assert.equal(await f.inputValue(),source);
    const at=source.indexOf('说明');
    await f.evaluate((n,a)=>n.setSelectionRange(a,a+2,'backward'),at);
    await q('#source').click();
    assert.deepEqual(await f.evaluate(n=>[n.value.slice(n.selectionStart,n.selectionEnd),n.selectionDirection]),['说明','backward']);
    await k.press('Escape');
    assert.equal(await read(),source,input);
    const saved=p.waitForEvent('download');await q('#save').click();
    const buffer=await readFile(await (await saved).path());
    assert.deepEqual(buffer,bytes,input);measured.push(buffer.length);
  }
  console.log('Mixed manuscript opening, typing and simulated paste byte counts',measured);
});
