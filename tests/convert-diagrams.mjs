import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const code='graph LR; A[开始] --> B{通过}; B -->|是| C([完成])';
const pie='pie title 交付方式\n"下载" : 60\n"浏览" : 40';
const fence=body=>'~~~mermaid\n'+body+'\n~~~';
const source=['# 文稿示例',fence(code),'## 统计',fence(pie),fence('bad unsupported syntax'),
  '~~~js\nconst n = 1;\n~~~','![图仅留文字](https://example.invalid/chart.svg)'].join('\n\n');
if(process.env.RILLMARK_TEST_CHAPTER)await test(async(p,k,f,q)=>{
  await p.context().setOffline(true);
  const requests=[];
  p.on('request',r=>{if(!r.url().startsWith('file:'))requests.push(r.url())});
  await p.goto(pathToFileURL(process.env.RILLMARK_TEST_CHAPTER).href);
  const images=q('img');
  assert.equal(await images.count(),2);
  await images.evaluateAll(items=>Promise.all(items.map(i=>i.decode())));
  for(const width of [1000,360]){
    await p.setViewportSize({width,height:720});
    assert.ok(await images.evaluateAll(items=>items.every(i=>{
      const r=i.getBoundingClientRect();
      return i.naturalWidth>0&&r.width>30&&r.left>=0&&r.right<=innerWidth+1&&
        Math.abs(r.height-r.width*i.naturalHeight/i.naturalWidth)<1;
    })));
  }
  assert.match(await q('body').innerText(),/文稿示例[\s\S]*统计[\s\S]*bad unsupported syntax/);
  assert.deepEqual(requests,[]);
});
else await test(async(p,k,f,q)=>{
  const urls=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))urls.push(r.url())});
  await p.addInitScript(()=>{
    window.sent=[];
    window.ipc={postMessage:text=>sent.push(JSON.parse(text))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const send=(text,id=12)=>p.evaluate(([text,documentId])=>rillNative({
    type:'opened',name:'文稿.md',documentId,text
  }),[text,id]);
  const box=q('#convert-settings');
  const open=async format=>{
    await q('#export').click();await q('#export-document').click();
    await box.locator('[name=format]').selectOption(format);
  };
  const images=box.locator('[name=convertDiagrams]');
  const submit=box.locator('button[type=submit]');
  const jobs=()=>p.evaluate(()=>sent.filter(v=>v.op==='exportDocument'));
  await send(source);
  for(const ext of ['docx','epub']){
    await open(ext);
    assert.ok(await images.isVisible()&&await images.isChecked());
    await submit.click();await box.waitFor({state:'detached'});
    const job=(await jobs()).at(-1);
    assert.equal(job.text,source);
    assert.equal(job.format,ext);
    assert.deepEqual(job.diagrams.map(v=>[v.language,v.source]),[['mermaid',code],['mermaid',pie]]);
    for(const diagram of job.diagrams){
      const bytes=Buffer.from(diagram.png,'base64');
      assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    }
    if(process.env.RILLMARK_TEST_OFFICE)
      await writeFile(join(process.env.RILLMARK_TEST_OFFICE,ext+'.json'),JSON.stringify(job),{flag:'wx'});
  }
  await open('docx');await images.uncheck();await submit.click();
  assert.equal((await jobs()).at(-1).diagrams,undefined);
  await open('pptx');assert.ok(!await images.isVisible());await submit.click();
  assert.equal((await jobs()).at(-1).diagrams,undefined);
  await open('epub');
  await p.evaluate(()=>{
    const real=diagramRaster;
    diagramRaster=(...args)=>new Promise(resolve=>window.resume=()=>resolve(real(...args)));
  });
  await submit.click();await p.waitForFunction(()=>!!window.resume);
  await k.press('Escape');await send('新稿',13);await p.evaluate(()=>window.resume());
  await p.waitForFunction(()=>!document.querySelector('#convert-settings'));
  assert.equal((await jobs()).length,4);
  assert.equal(await p.evaluate(()=>serialized()),'新稿');
  await open('docx');assert.ok(!await images.isVisible());
  assert.deepEqual(urls,[]);
});
