// Run in the Mac WebKit harness with the packaged page. This holds only
// the prefix response, never the input or rendering event handlers.
import assert from 'node:assert/strict';
import {test} from '../browser.mjs';
import {mathSeek} from '../helpers/mac-math-seek.mjs';

const text=[
  '## 河面上的涟漪',
  '把水滴落下的位置看作圆心。保持半径 $r$ 不变，把圆心向右移一格，圆的面积会变吗？',
  '$$\\sq{(x-2)} + \\sq{(y-1)} = \\sq{r}\\label{circle}$$',
  '在式 $\\eqref{circle}$ 里，圆心的位置由括号里的两个常数决定。',
  '### 半径和面积',
  '圆心移到哪里，都不会改变下面的关系。',
  '$$ A = \\pi r^2 \\tag{A} $$',
  ''
].join('\n\n');

await test(async(p,k,f,q)=>{
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  const measure=async label=>{
    await p.evaluate(async()=>{await document.fonts.ready;await new Promise(requestAnimationFrame)});
    const result=await p.evaluate(()=>{
      const field=active?.field;
      return {same:field===initialField,top:Math.round((field??paper.querySelector('h2')).getBoundingClientRect().top),
        labels:[...paper.querySelectorAll('math[display=block]')].map(e=>e.textContent),
        dirty,edits:pageEdits.size};
    });
    console.log(label,JSON.stringify(result));
    const top=label==='reading'?Math.max(0,result.top-20):0;
    const last=await q('math[display=block]').last().boundingBox();
    const bottom=Math.min(695,Math.ceil(last.y+last.height+28));
    await p.screenshot({path:'test-results/circle-'+label+'.png',animations:'disabled',clip:{x:0,y:top,width:920,height:bottom-top}});
    return result;
  };
  const at=text.indexOf('x-2')+2;
  await mathSeek(p,q,text,at);
  await f.evaluate(el=>{const pos=el.value.indexOf('x-2')+2;el.setSelectionRange(pos,pos+1,'backward')});
  await q('.tex-wait').waitFor();
  const before=await measure('loading');
  assert.deepEqual(before.labels,['A=πr2(A)']);
  await p.evaluate(()=>releaseMath());
  await q('.equation-preview msup').first().waitFor();
  const after=await measure('ready');
  assert.equal(after.top,before.top);
  assert.ok(after.same&&!after.dirty&&!after.edits);
  assert.match(after.labels[0],/\(3\)$/);
  assert.equal(await q('a[data-equation]').first().textContent(),'(3)');
  await k.insertText('3');
  assert.equal(await p.evaluate(()=>state.text.endsWith(tail.replace('x-2','x-3'))),true);
  const edit=await measure('edit');
  assert.equal(edit.edits,1);
  await k.press('Meta+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  await k.press('Escape');
  await p.waitForFunction(()=>!active);
  assert.ok(await p.evaluate(()=>state.text.endsWith(tail)));
  const restored=await measure('reading');
  assert.deepEqual(restored.labels,after.labels);
},{width:920,height:740});
