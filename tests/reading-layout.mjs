import {test} from './browser.mjs';
import assert from 'node:assert/strict';

const body=['# 阅读排版','中文与 English 内容','段落二',
  '| 天体 | 质量 | 轨道 | 时长 |\n| --- | --- | --- | --- |\n| 地球 | 1 | 1 | 365 |',
  '$$\\frac{1}{2}mv^2\\tag{A}$$','~~~rs\nfn main() {}\n~~~'].join('\n\n');
const load=p=>p.evaluate(text=>loadFile({name:'正文.md',text}),body);
const metrics=p=>p.evaluate(()=>{
  const paper=document.querySelector('#paper');
  const style=getComputedStyle(paper);
  const block=paper.querySelector('.paragraph');
  return [paper.clientWidth,parseFloat(style.lineHeight),parseFloat(getComputedStyle(block).marginBottom)];
});
await test(async(p,k,f,q)=>{
  await load(p);
  const before=await metrics(p);
  assert.deepEqual(before,[800,31.5,18]);
  const code=()=>q('pre').evaluate(el=>getComputedStyle(el).lineHeight);
  const codeLine=await code();
  await q('#paper p').first().click();
  const text='这是一段中英文 mixed example。'.repeat(35);
  await f.fill(text);
  await f.evaluate(el=>{window.fieldBefore=el;el.setSelectionRange(2,8,'backward');});
  await q('#view').click();
  await q('#measure-narrow').click();
  await q('#leading-tight').click();
  await q('#spacing-loose').click();
  assert.deepEqual(await metrics(p),[640,27,27]);
  await q('#measure-wide').click();
  await q('#leading-loose').click();
  await q('#spacing-tight').click();
  assert.deepEqual(await metrics(p),[1040,37.8,9.9]);
  await q('#reading-chinese').click();
  assert.deepEqual(await metrics(p),[1040,37.8,9.9]);
  assert.equal(await code(),codeLine);
  await k.press('Escape');
  assert.ok(await f.evaluate(el=>el===window.fieldBefore&&el===document.activeElement&&
    el.selectionStart===2&&el.selectionEnd===8&&el.selectionDirection==='backward'&&el.clientHeight>=el.scrollHeight));
  assert.equal(await f.inputValue(),text);
  await k.press('Control+z');
  assert.ok(await p.evaluate(text=>serialized()===text&&!dirty,body));
  await p.reload();
  await q('body[data-ready]').waitFor();
  await load(p);
  assert.deepEqual(await metrics(p),[1040,37.8,9.9]);
  await q('#source').click();
  assert.equal((await q('#paper').boundingBox()).width,800);
  assert.equal(await f.inputValue(),body);
  await q('#source').click();
  await q('#view').click();
  for(const option of ['measure','leading','spacing']) await q('#'+option+'-auto').click();
  assert.deepEqual(await metrics(p),[684,35.1,18]);
  await q('#reading-sans').click();
  assert.deepEqual(await metrics(p),before);
},{width:1280,height:760});

await test(async(p,k,f,q)=>{
  await p.emulateMedia({colorScheme:'dark'});
  await load(p);
  await p.evaluate(()=>document.fonts.ready);
  await q('#view').click();
  await q('#theme-dark-ocean').click();
  await q('#measure-wide').click();
  await q('#leading-loose').click();
  await q('#spacing-loose').click();
  await k.press('Escape');
  for (const width of [320,640,768,1100]) {
    await p.setViewportSize({width,height:720});
    const info=await p.evaluate(()=>{
      const rect=sel=>document.querySelector(sel).getBoundingClientRect();
      const row=rect('math[display=block]');
      const label=rect('mtd mtext');
      return {
        overflow:['body','#scroll','#paper'].filter(sel=>{
          const el=document.querySelector(sel);return el.scrollWidth>el.clientWidth+1;
        }),
        gap:rect('.math').top-rect('.table').bottom,
        aligned:Math.abs(label.right-row.right)<1,
        visible:row.left>=rect('#paper').left-1&&row.right<=rect('#paper').right+1,
        width:rect('#paper').width
      };
    });
    assert.deepEqual(info.overflow,[]);
    assert.ok(info.aligned&&info.visible&&info.gap>=23,JSON.stringify({width,info}));
    assert.equal(info.width,width-(width<=680?40:64));
  }
  await q('td').first().click();
  const cell=q('.grid-editor input').first();
  await cell.evaluate(el=>window.firstCell=el);
  await q('#view').click();
  await q('#measure-narrow').click();
  await k.press('Escape');
  assert.ok(await cell.evaluate(el=>el===window.firstCell));
  assert.ok(await p.evaluate(text=>serialized()===text&&!dirty,body));
});

await test(async(p,k,f,q)=>{
  await p.evaluate(async()=>{
    const text='段落中文混排 Text 🌛\n\n'.repeat(105000);
    await webOpen(new File([text],'长文.md'));
    await flow.jump({page:20,offset:20});
  });
  await q('#paper.continuous textarea').waitFor();
  const point=await p.evaluate(()=>flow.cursor());
  const before=await f.boundingBox();
  await q('#view').click();
  await q('#measure-narrow').click();
  await q('#leading-loose').click();
  await q('#spacing-tight').click();
  await k.press('Escape');
  await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.deepEqual(await p.evaluate(()=>flow.cursor()),point);
  assert.ok(Math.abs((await f.boundingBox()).y-before.y)<90);
  assert.deepEqual(await metrics(p),[640,37.8,9.9]);
  assert.ok(await p.evaluate(()=>!pageEdits.size&&!dirty));
  await k.insertText('写');
  assert.equal(await p.evaluate(()=>pageEdits.size),1);
  await k.press('Control+z');
  assert.ok(await p.evaluate(()=>!pageEdits.size&&!dirty));
});
