// Run via tests/combined-export.py. All three outputs must start with
// exactly the same UTF-8 manuscript, including the embedded illustration.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {test} from '../browser.mjs';
import {printPDF} from '../print-pdf.js';

const root=process.env.RILLMARK_TEST_OFFICE;
assert.ok(root);
const write=(name,data)=>writeFile(join(root,name),data,{flag:'wx'});

await test(async(p,k,f,q)=>{
  await p.context().setOffline(true);
  const external=[];
  p.on('request',r=>{if(!/^(file|data|blob):/.test(r.url()))external.push(r.url())});
  if(process.env.RILLMARK_TEST_CHAPTER){
    await p.goto(pathToFileURL(process.env.RILLMARK_TEST_CHAPTER).href);
    await q('img').evaluateAll(images=>Promise.all(images.map(i=>i.decode())));
    const proof={};
    for(const width of [360,880]){
      await p.setViewportSize({width,height:860});
      await p.evaluate(()=>document.fonts.ready);
      await p.screenshot({path:join(root,'epub-'+width+'.png'),fullPage:true});
      const boxes=await q('body').evaluate(node=>[...node.querySelectorAll('img,table,math')].map(el=>{
        const r=el.getBoundingClientRect();
        return {name:el.localName,left:r.left,right:r.right,width:r.width,height:r.height,
          ratio:el.naturalWidth?el.naturalWidth/el.naturalHeight:null};
      }));
      proof[width]=boxes;
      assert.equal(boxes.filter(r=>r.name==='img').length,2);
      assert.equal(boxes.filter(r=>r.name==='math').length,2);
      assert.equal(boxes.filter(r=>r.name==='table').length,1);
      for(const r of boxes){
        assert.ok(r.left>=0&&r.right<=width+.5&&r.width>0&&r.height>0,JSON.stringify(r));
        if(r.ratio)assert.ok(r.width>=125&&Math.abs(r.height-r.width/r.ratio)<1,JSON.stringify(r));
      }
    }
    const session=await p.context().newCDPSession(p);
    await session.send('DOM.enable');
    await session.send('CSS.enable');
    const {root:doc}=await session.send('DOM.getDocument');
    proof.fonts={};
    for(const selector of ['h1','p','math mi','msqrt mn']){
      const {nodeId}=await session.send('DOM.querySelector',{nodeId:doc.nodeId,selector});
      const {fonts}=await session.send('CSS.getPlatformFontsForNode',{nodeId});
      proof.fonts[selector]=fonts;
    }
    await write('epub-layout.json',JSON.stringify(proof,null,2));
    await session.detach();
    assert.deepEqual(external,[]);
    return;
  }
  await p.addInitScript(()=>{
    window.jobs=[];
    window.ipc={postMessage:text=>jobs.push(JSON.parse(text))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const png=await p.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=860;canvas.height=320;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#f1f7fb';ctx.fillRect(0,0,860,320);
    ctx.lineWidth=6;ctx.lineJoin='round';ctx.strokeStyle='#12679d';
    ctx.beginPath();ctx.moveTo(260,38);ctx.lineTo(260,266);ctx.lineTo(564,266);ctx.stroke();
    ctx.lineWidth=4;ctx.strokeRect(260,241,25,25);
    ctx.strokeStyle='#bc4a10';ctx.lineWidth=6;
    ctx.beginPath();ctx.moveTo(260,38);ctx.lineTo(564,266);ctx.stroke();
    ctx.font='bold 32px Arial';ctx.fillStyle='#104970';
    ctx.fillText('3 cm',154,163);ctx.fillText('4 cm',374,305);
    ctx.fillStyle='#913708';ctx.fillText('5 cm',444,138);
    return canvas.toDataURL('image/png');
  });
  const diagram='flowchart LR\nA[测量两边] --> B[平方相加] --> C[计算斜边]';
  const text=['# 三角形测量记录','两条直角边分别长 3 厘米和 4 厘米。橙色线段是斜边。',
    '![直角三角形示意图]('+png+')','已知 $a=3$，利用勾股定理计算斜边。',
    '$$\nc=\\sqrt{3^2+4^2}=5\n$$',
    '| 项目 | 长度（厘米） |\n| :--- | ---: |\n| 短边 | 3 |\n| 长边 | 4 |\n| 斜边 | 5 |',
    '~~~mermaid\n'+diagram+'\n~~~','核验结果与图中标注一致。'].join('\n\n');
  await write('sample.md',text);
  await write('chromium.txt',p.context().browser().version());
  await write('triangle.png',Buffer.from(png.split(',')[1],'base64'));
  await p.evaluate(text=>{
    state.inline=true;
    rillNative({type:'opened',name:'测量记录.md',documentId:17,text});
  },text);
  for(const format of ['docx','epub']){
    await q('#export').click();await q('#export-document').click();
    const box=q('#convert-settings');
    await box.locator('[name=format]').selectOption(format);
    await box.locator('button[type=submit]').click();
    await box.waitFor({state:'detached'});
    const job=await p.evaluate(()=>jobs.filter(m=>m.op==='exportDocument').at(-1));
    assert.equal(job.format,format);assert.equal(job.text,text);
    assert.deepEqual(job.diagrams.map(d=>d.source),[diagram]);
    await write(format+'.json',JSON.stringify(job));
  }
  await q('#export').click();await q('#print').click();
  await p.waitForFunction(()=>jobs.some(m=>m.op==='print'));
  await p.emulateMedia({media:'print'});
  await q('#print-document img').evaluateAll(images=>Promise.all(images.map(i=>i.decode())));
  assert.equal(await q('#print-document img').count(),1);
  assert.equal(await q('#print-document math').count(),2);
  assert.equal(await q('#print-document table').count(),1);
  assert.equal(await q('#print-document>svg').count(),1);
  const {body}=await printPDF(p,'sample',1);
  for(const word of ['三角形测量记录','短边','长边','斜边','测量两边','平方相加','计算斜边','核验结果'])
    assert.ok(body[0].replace(/\s/g,'').includes(word),body[0]);
  assert.equal(await p.evaluate(()=>serialized()),text);
  assert.deepEqual(external,[]);
});
