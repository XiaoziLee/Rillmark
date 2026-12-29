// RILLMARK_MAC_VISUAL_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {wheelTargets} from './mac-paragraph-scroll.mjs';

const equation=i=>'甲乙 \\(E=mc^2\\) 丙丁'+i;
const label=i=>'甲[乙丙](#丁戊己)丁戊己 '+i;
const content=i=>'位置看这里'+i+' 查看关系\r\n\r\n'+equation(i)+'\r\n\r\n对照这句话'+i+' 查看标记\r\n\r\n'+label(i);
const source='\ufeff'+Array.from({length:1100},(_,i)=>{
  const body=content(i);
  return body+'\r\n\r\n'+'p'.repeat(3072-Buffer.byteLength(body)-8)+'\r\n\r\n';
}).join('')+'末页\n换行\r不要改🌙';

export async function macVisualScroll(exercise){
  await exercise(source,async({p,key,open,check,disk,history,save})=>{
    await p.waitForFunction(()=>state.large&&!flow.reading&&paper.querySelector('.flow-run math'));
    const {pick,windows,report}=wheelTargets(p);
    const land=async(direction,limit,math)=>{
      const n=await pick(direction,limit,'p',math?'位置看这里':'对照这句话');
      await key.press('Meta+ArrowLeft');
      for(let j=0;j<(math?4:5);j++)await key.press('ArrowRight');
      await key.press('ArrowDown');
      const row=math?equation(n):label(n),at=math?row.indexOf('E='):row.lastIndexOf('己');
      assert.deepEqual(await p.evaluate(()=>{
        const f=active?.field;
        return [f?.value,f?.selectionStart,f?.selectionEnd,f===document.activeElement,
          !!active?.node.querySelector('.inline-preview msup')];
      }),[row,at,at,true,math]);
      return n;
    };
    const first=await land(1,81,true);
    await key.insertText('Z');
    const a=source.replace(equation(first),equation(first).replace('E=','ZE='));
    await check(source,a);await history();await check(source,source);await history(true);await check(source,a);
    await key.press('Escape');
    const second=await land(1,175,false);
    const b=a.replace(label(second),label(second).replace('己 ',' '));
    // Rust has received A. A later delete must stay dirty until saved again.
    await save('liveSavePages',async()=>key.press('Delete'));
    await disk(a);await check(a,b);await history();await check(a,a);await history(true);await check(a,b);
    await key.press('Escape');
    const last=await land(-1,42,true);
    await key.press('Delete');
    const c=b.replace(equation(last),equation(last).replace('E=','='));
    await check(a,c);await save('liveSavePages');await disk(c);
    await history();await check(c,b);await save('liveSavePages');await disk(b);
    await history(true);await check(b,c);await save('liveSavePages');await disk(c);
    await open();await disk(c);await check(c,c);
    assert.ok(windows.size>=3);
    console.log(JSON.stringify({...report(),bytes:Buffer.byteLength(c),sha256:createHash('sha256').update(c).digest('hex')}));
  });
}
