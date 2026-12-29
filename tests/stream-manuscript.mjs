import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

// Four independent pieces of live content, including a TeX group cut at
// exactly 64 KiB, a table cut at the midpoint and a fake heading in a fence.
await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(10000);
  const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';
  const section=title=>('## '+title+'\n\n~~~md\n# 伪标题\n~~~\n\n'+
    '$$\n\\frac{1}{\\sqrt{x^2+1}}\\tag{'+title+'}\n$$\n\n'+
    '|项目|值|\n|---|---:|\n|'+title+'|🌏|\n\n![图'+title+']('+png+')\n\n- [ ] 校验'+title+'\n\n').replaceAll('\n','\r\n');
  let source='\ufeff'+section('开头');
  const pad=(at,chunk,cut)=>{
    let left=at-Buffer.byteLength(source)-Buffer.byteLength(chunk.slice(0,chunk.indexOf(cut)))-1;
    assert.ok(left>500);
    const row='abcdefghijk '.repeat(12)+'\r\n\r\n';
    source+=row.repeat(Math.floor((left-8)/row.length))+'z'.repeat((left-8)%row.length+4)+'\r\n\r\n'+chunk;
  };
  pad(65536,section('接缝'),'sqrt');
  pad(20*65536,section('中部'),'🌏');
  pad(40*65536,section('结尾'),'校验');
  const open=async(name,buffer)=>{
    const pick=p.waitForEvent('filechooser');await q('#open').click();
    await (await pick).setFiles({name,mimeType:'text/markdown',buffer});
    if(await p.evaluate(()=>dirty))await p.getByRole('button',{name:'放弃更改'}).click();
    await p.waitForFunction(name=>state.name===name&&state.large,name);
  };
  await open('实验.md',Buffer.from(source));
  await q('#outline').click();await q('#outline-pin').click();
  const titles=q('.outline-title');
  const inspect=async name=>{
    const heading=q('#paper h2').filter({hasText:name});
    await titles.filter({hasText:name}).click();
    await heading.waitFor();
    await q('#paper math mfrac').first().waitFor();
    await q('td').filter({hasText:name}).waitFor();
    await p.waitForFunction(name=>document.querySelector('#paper img[alt="图'+name+'"]')?.naturalWidth===1,name);
    assert.equal(await heading.count(),1);
    assert.equal(await q('#paper msqrt').count(),1);
    assert.equal(await q('#paper table').count(),1);
    assert.equal(await q('td').filter({hasText:'🌏'}).count(),1);
    await q('#scroll').hover();
    for(const step of [285,-206]){
      await p.mouse.wheel(0,step);
      await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
      assert.ok(await p.evaluate(()=>[...document.querySelectorAll('#paper .block')].some(b=>{
        const rect=b.getBoundingClientRect(),v=scrollPane.getBoundingClientRect();
        return rect.bottom>v.top&&rect.top<v.bottom;
      })));
    }
  };
  await titles.filter({hasText:'结尾'}).waitFor();
  assert.deepEqual(await titles.allTextContents(),['开头','接缝','中部','结尾']);
  for(const name of ['开头','接缝','中部','结尾']){
    await inspect(name);
    await p.getByRole('checkbox',{name:'校验'+name,exact:true}).click();
    await p.getByRole('checkbox',{name:'校验'+name,checked:true}).waitFor();
  }
  for(const name of ['中部','接缝','开头']){
    await inspect(name);
    assert.ok(await p.getByRole('checkbox',{name:'校验'+name,exact:true}).isChecked());
  }
  const save=p.waitForEvent('download');await q('#save').click();
  const bytes=await readFile(await (await save).path());
  const expected=Buffer.from(source.replaceAll('[ ] 校验','[x] 校验'));
  assert.ok(bytes.equals(expected),'only the four marker bytes should change');
  await open('复核.md',bytes);
  if(!await q('#outline-panel').isVisible()){await q('#outline').click();await q('#outline-pin').click()}
  await inspect('中部');
  assert.ok(await p.getByRole('checkbox',{name:'校验中部',exact:true}).isChecked());
},{width:1200,height:824});
