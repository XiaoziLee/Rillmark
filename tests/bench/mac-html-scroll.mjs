// RILLMARK_MAC_HTML_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {wheelTargets} from './mac-paragraph-scroll.mjs';

const block=(i,name='风速')=>'<p align="center">\r\n  <strong>'+name+i+'🪁</strong>\r\n</p>';
const picture='<picture>\r\n  <img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" alt="风向">\r\n</picture>';
const source='\ufeff'+Array.from({length:1100},(_,i)=>{
  const start=['### 海岸'+i,block(i),picture,'$$\r\nv=\\frac{'+(i+1)+'}{t}\r\n$$','> 观察阵风',''].join('\r\n\r\n');
  return start+'i'.repeat(3072-Buffer.byteLength(start)-4)+'\r\n\r\n';
}).join('')+'末页\n保留\r换行🌱';

export async function macHTMLScroll(exercise){
  await exercise(source,async({p,key,open,check,disk,history,save})=>{
    await p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&
      paper.querySelector('.flow-run .static-html img')&&paper.querySelector('.flow-run mfrac'));
    const {pick,windows,report}=wheelTargets(p);
    const focus=async(direction,limit)=>{
      const n=await pick(direction,limit,'.static-html p','风速','strong');
      assert.deepEqual(await p.evaluate(()=>[active.htmlSource,active.field.value,active.node.querySelector('.mac-html-layer')?.textContent]),
        [true,block(n).replaceAll('\r\n','\n'),block(n).replaceAll('\r\n','\n')]);
      await key.press('Meta+ArrowLeft');
      for(const _ of '  <strong>')await key.press('ArrowRight');
      assert.equal(await p.evaluate(()=>active.field.selectionStart),block(n).replaceAll('\r\n','\n').indexOf('风速'));
      return n;
    };
    let base=source;
    const commit=async value=>{
      await save('liveSavePages');await disk(value);base=value;await check(base,value);
    };
    const n=await focus(1,88);
    await key.insertText('实测');
    const a=source.replace(block(n),block(n,'实测风速'));
    await check(base,a);await history();await check(base,source);
    await history(true);await check(base,a);await key.press('Escape');
    const m=await focus(1,175);
    await key.press('Delete');
    const b=a.replace(block(m),block(m,'速'));
    await check(base,b);await history();await check(base,a);
    await history(true);await check(base,b);await key.press('Escape');
    const j=await focus(-1,51);
    await key.insertText('上午');
    const c=b.replace(block(j),block(j,'上午风速'));
    await check(base,c);await disk(source);assert.ok(windows.size>=3);
    await commit(c);
    await history();await check(base,b);await disk(c);await commit(b);
    await history(true);await check(base,c);await disk(b);await commit(c);
    await open();await disk(c);await check(c,c);
    console.log(JSON.stringify({...report(),bytes:Buffer.byteLength(c),sha256:createHash('sha256').update(c).digest('hex')}));
  });
}
