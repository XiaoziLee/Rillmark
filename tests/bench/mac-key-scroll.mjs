// RILLMARK_MAC_KEYS_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {wheelTargets} from './mac-paragraph-scroll.mjs';
import {createHash} from 'node:crypto';

const title=n=>'### 镜头'+n+' 🌅 sunrise';
const source='\ufeff'+Array.from({length:1100},(_,i)=>{
  const start=title(i)+'\r\n\r\n> 保持现场文字。\r\n\r\n';
  return start+'p'.repeat(3072-Buffer.byteLength(start)-4)+'\r\n\r\n';
}).join('')+'文末\n混合\r换行🌱';

export async function macKeyScroll(exercise){
  await exercise(source,async({p,key,open,check,disk,history,save})=>{
    const {pick,report}=wheelTargets(p);
    await p.waitForFunction(()=>state.large&&!flow.reading&&paper.querySelector('.flow-run h3'));
    const n=await pick(1,88,'h3','镜头');
    const selected=()=>p.evaluate(()=>active?.field?.value.slice(...selection()));
    await key.press('Meta+ArrowRight');await key.press('Meta+d');
    await p.waitForFunction(()=>!flow.reading);
    assert.equal(await selected(),'sunrise');
    const from=await p.evaluate(()=>flow.cursor());
    let distance=0;
    await p.locator('#scroll').hover();
    for(;distance<260;distance++){
      await p.mouse.wheel(0,620);
      if(await p.evaluate(async page=>{
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        return !active&&!flow.reading&&flow.store.pieces[0].page>page;
      },from.page))break;
    }
    assert.ok(distance<260);
    await key.press('Meta+j');
    await p.waitForFunction(()=>!flow.reading&&!!active?.field&&active.field===document.activeElement);
    assert.deepEqual(await p.evaluate(()=>flow.cursor()),from);
    assert.equal(await selected(),'sunrise');
    await check(source,source);
    await key.press('Meta+Shift+d');await p.waitForFunction(()=>dirty&&!flow.reading);
    const deleted=source.replace(title(n),title(n).replace(' sunrise',''));
    await check(source,deleted);
    await history();await check(source,source);assert.equal(await selected(),'sunrise');
    await key.insertText('晨光');const typed=source.replace(title(n),title(n).replace('sunrise','晨光'));
    await check(source,typed);await disk(source);
    await save('liveSavePages');await disk(typed);await check(typed,typed);
    await history();await check(typed,source);await disk(typed);
    await save('liveSavePages');await disk(source);await check(source,source);
    await history(true);await check(source,typed);
    await save('liveSavePages');await disk(typed);await check(typed,typed);
    await open();await disk(typed);await check(typed,typed);
    const {steps}=report();
    console.log(JSON.stringify({title:n,steps:steps+distance+1,page:from.page,bytes:Buffer.byteLength(typed),
      sha256:createHash('sha256').update(typed).digest('hex')}));
  });
}
