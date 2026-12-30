// RILLMARK_MAC_FORMULA_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {wheelTargets} from './mac-paragraph-scroll.mjs';

const body=i=>'E='+i+'+\\frac{1}{2}mv^2';
const source='\ufeff'+Array.from({length:1100},(_,i)=>{
  const start='### 动能'+i+'🌱\r\n\r\n$$\r\n'+body(i)+'\r\n$$\r\n\r\n> 观察'+i+'\r\n\r\n';
  return start+'i'.repeat(3072-Buffer.byteLength(start)-4)+'\r\n\r\n';
}).join('')+'末页\n不要改变\r换行🌙';

export async function macFormulaScroll(exercise){
  await exercise(source,async({p,key,open,check,disk,history,save})=>{
    await p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&paper.querySelector('.flow-run h3'));
    const {pick,windows,report}=wheelTargets(p);
    const verify=async(text,a=3,b=a)=>{
      assert.deepEqual(await p.evaluate(()=>{
        const f=active?.field;
        return [f===document.activeElement,f?.value,f?.selectionStart,f?.selectionEnd,
          !!active?.node.querySelector('.mac-equation'),!!active?.node.querySelector('.equation-preview mfrac')];
      }),[true,'$$\n'+text+'\n$$',a,b,true,true]);
    };
    const enter=async(direction,index)=>{
      const n=await pick(direction,index,'h3','动能');
      await key.press('Meta+ArrowLeft');await key.press('ArrowRight');await key.press('ArrowRight');
      const origin=await p.evaluate(()=>[active.field.value,active.field.selectionStart]);
      assert.deepEqual(origin,['### 动能'+n+'🌱',6]);
      await key.press('ArrowDown');await verify(body(n));
      await key.press('ArrowUp');
      assert.deepEqual(await p.evaluate(()=>[active.field.value,active.field.selectionStart]),origin);
      await key.press('ArrowDown');await verify(body(n));return n;
    };
    let base=source;
    const commit=async text=>{
      await save('liveSavePages');await disk(text);base=text;await check(base,text);
    };
    const n=await enter(1,88);
    await key.press('Backspace');await verify(body(n));await check(base,source);
    await key.insertText('Z');await verify('Z'+body(n),4);
    const a=source.replace(body(n),'Z'+body(n));
    await check(base,a);await history();await check(base,source);await verify(body(n));
    await history(true);await check(base,a);await key.press('Escape');

    const m=await enter(1,175);
    await key.press('Delete');
    const b=a.replace(body(m),body(m).slice(1));
    await check(base,b);await verify(body(m).slice(1));
    await history();await check(base,a);await verify(body(m));
    await key.press('Meta+a');await verify(body(m),3,3+body(m).length);
    const cases='f(x)=\\begin{cases}\\sqrt{x}&x>0\\\\\\dfrac{1}{2}&x\\le0\\end{cases}';
    await key.insertText(cases);await verify(cases,3+cases.length);
    assert.equal(await p.locator('.equation-preview .rm-mixed-cases msqrt').count(),1);
    const c=a.replace(body(m),cases);
    await check(base,c);await key.press('Meta+Enter');
    assert.equal(await p.evaluate(()=>active.field.value),'');
    const next='> 观察'+m+'\r\n';
    const continued=c.replace(next,'\r\n\r\n'+next);
    await check(base,continued);await key.insertText('复核');
    await check(base,c.replace(next,'复核\r\n\r\n'+next));
    await history();await check(base,continued);await history();await check(base,c);
    await key.press('ArrowDown');assert.equal(await p.evaluate(()=>active.field.value),'> 观察'+m);
    await key.press('Escape');
    const j=await enter(-1,51);
    await key.press('ArrowUp');await key.press('ArrowDown');await verify(body(j));
    await key.insertText('A');
    const d=c.replace(body(j),'A'+body(j));
    await check(base,d);assert.ok(windows.size>=3);
    await disk(source);await commit(d);
    await history();await check(base,c);await disk(d);await commit(c);
    await history(true);await check(base,d);await disk(c);await commit(d);
    await open();await disk(d);await check(d,d);

    // Revisit an untouched portion after reopening. Hold a real page
    // save between the lower and upper limits of a display sum.
    await p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&paper.querySelector('.flow-run h3'));
    const r=await enter(1,122);
    const first='\\sum_{i=10}',more='^{n-1} \\frac{x_i}{i}';
    await key.press('Meta+a');await key.insertText(first);
    assert.equal(await p.locator('.equation-preview munder.rm-series').count(),1);
    const one=d.replace(body(r),first),both=d.replace(body(r),first+more);
    await check(d,one);
    await save('liveSavePages',async()=>{
      await key.insertText(more);await verify(first+more,3+first.length+more.length);
      assert.equal(await p.locator('.equation-preview munderover.rm-series').count(),1);
      await check(d,both);
    });
    base=one;
    await disk(one);await check(base,both);await history();await check(base,one);
    assert.equal(await p.locator('.equation-preview munder.rm-series').count(),1);
    await history(true);await check(base,both);await commit(both);
    await open();await disk(both);await check(both,both);
    console.log(JSON.stringify({...report(),bytes:Buffer.byteLength(both),sha256:createHash('sha256').update(both).digest('hex')}));
  });
}
