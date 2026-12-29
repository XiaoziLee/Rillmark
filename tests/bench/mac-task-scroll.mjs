// RILLMARK_MAC_TASKS_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {wheelTargets} from './mac-paragraph-scroll.mjs';

const title=n=>'### 日出'+n+' 🌅';
const tasks=n=>'- 拍摄'+n+'\r\n- [ ] 核对\r\n  说明🌙 sunrise\r\n  - 子项\r\n- [ ] 核对';
const source='\ufeff'+Array.from({length:1100},(_,i)=>{
  const start=title(i)+'\r\n\r\n'+tasks(i)+'\r\n\r\n';
  return start+'p'.repeat(3072-Buffer.byteLength(start)-4)+'\r\n\r\n';
}).join('')+'文末\n混合\r换行🌱';

export async function macTaskScroll(exercise){
  await exercise(source,async({p,key,open,check,disk,history,save})=>{
    const {pick,report,windows}=wheelTargets(p);
    const selected=()=>p.evaluate(()=>active?.field?.value.slice(...selection()));
    await p.waitForFunction(()=>state.large&&!flow.reading&&paper.querySelector('.flow-run h3'));
    const h=await pick(1,88,'h3','日出');
    await key.press('Meta+=');
    const raised=source.replace(title(h),title(h).slice(1));
    await check(source,raised);await history();await check(source,source);
    await history(true);await check(source,raised);await key.press('Escape');
    const n=await pick(1,175,'ul > li:first-child','拍摄');
    for(let i=0;i<2;i++){
      await key.press('Meta+ArrowRight');await key.press('ArrowRight');
    }
    await key.press('Meta+ArrowRight');await key.press('Meta+d');
    assert.equal(await selected(),'sunrise');
    const checked=tasks(n).replace('[ ]','[x]');
    await key.press('Control+x');await check(source,raised.replace(tasks(n),checked));
    const nested='- 拍摄'+n+'\r\n  - [x] 核对\r\n    说明🌙 sunrise\r\n    - 子项\r\n- [ ] 核对';
    await key.press('Meta+]');assert.equal(await selected(),'sunrise');
    const first=raised.replace(tasks(n),nested);
    await check(source,first);await disk(source);
    const deleted=raised.replace(tasks(n),nested.replace('sunrise',''));
    await save('liveSavePages',async()=>{
      await key.press('Backspace');await check(source,deleted);
    });
    await disk(first);await check(first,deleted);
    await history();await check(first,first);
    await history();await check(first,raised.replace(tasks(n),checked));
    assert.equal(await selected(),'sunrise');
    await history(true);await check(first,first);assert.equal(await selected(),'sunrise');
    await key.insertText('晨光');
    const typed=raised.replace(tasks(n),nested.replace('sunrise','晨光'));
    await check(first,typed);await key.press('Escape');
    await pick(-1,51,'h3','日出');assert.ok(windows.size>=3);
    await save('liveSavePages');await disk(typed);await check(typed,typed);
    await history();await check(typed,first);await disk(typed);
    await save('liveSavePages');await disk(first);await check(first,first);
    await history(true);await check(first,typed);
    await save('liveSavePages');await disk(typed);await check(typed,typed);
    await open();await disk(typed);await check(typed,typed);
    console.log(JSON.stringify({...report(),bytes:Buffer.byteLength(typed),
      sha256:createHash('sha256').update(typed).digest('hex')}));
  });
}
