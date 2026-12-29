// RILLMARK_MAC_INLINE_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {wheelTargets} from './mac-paragraph-scroll.mjs';

const body='x+\\frac{a}{b}';
const line=(n,tex=body)=>'试样'+n+' 🪁 **右侧** \\('+body+'\\)，再测 \\('+tex+'\\)。';
const source='\ufeff'+Array.from({length:1100},(_,i)=>{
  const start=line(i)+'\r\n\r\n';
  return start+'i'.repeat(3072-Buffer.byteLength(start)-4)+'\r\n\r\n';
}).join('')+'末页\n保留\r换行🌙';

export async function macInlineScroll(exercise){
  await exercise(source,async({p,key,open,check,disk,history,save})=>{
    await p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&paper.querySelector('.flow-run mfrac'));
    const {pick,windows,report}=wheelTargets(p);
    const selected=async n=>{
      assert.deepEqual(await p.evaluate(()=>{
        const f=active?.field;
        return [f===document.activeElement,f?.selectionStart,f?.value.slice(f.selectionStart,f.selectionEnd),
          !!active?.node.querySelector('.inline-sheet mfrac'),!!active?.node.querySelector('.mac-tex-float mfrac')];
      }),[true,line(n).lastIndexOf(body),body,true,true]);
    };
    const enter=async(direction,limit)=>{
      const n=await pick(direction,limit,'p','试样','.mac-math-strip:last-of-type mfrac > mi:last-child');
      await selected(n);return n;
    };
    let base=source;
    const commit=async text=>{
      await save('liveSavePages');await disk(text);base=text;await check(base,text);
    };
    const n=await enter(1,88);
    await key.insertText('x+\\sqrt{d}');
    const a=source.replace(line(n),line(n,'x+\\sqrt{d}'));
    await check(base,a);await history();await check(base,source);await selected(n);
    await history(true);await check(base,a);await key.press('Escape');
    const m=await enter(1,175);
    await key.press('Backspace');
    const cut=a.replace(line(m),line(m,''));
    await check(base,cut);await history();await check(base,a);await selected(m);
    await key.press('ArrowRight');await key.type('+\\sq');
    await p.locator('.mac-inline-picker msqrt').waitFor();
    await key.press('Tab');await key.type('t');await key.press('Tab');
    const b=a.replace(line(m),line(m,body+'+\\sqrt{t}'));
    await check(base,b);await key.press('Escape');
    const j=await enter(-1,51);assert.ok(windows.size>=3);
    await key.press('Delete');await check(base,b.replace(line(j),line(j,'')));
    await history();await check(base,b);await selected(j);
    await key.insertText('z^2');
    const c=b.replace(line(j),line(j,'z^2'));
    await check(base,c);await disk(source);await commit(c);
    await history();await check(base,b);await disk(c);await selected(j);await commit(b);
    await history(true);await check(base,c);await disk(b);await commit(c);
    await open();await disk(c);await check(c,c);
    console.log(JSON.stringify({...report(),bytes:Buffer.byteLength(c),sha256:createHash('sha256').update(c).digest('hex')}));
  });
}
