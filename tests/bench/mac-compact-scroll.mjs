// RILLMARK_MAC_COMPACT_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {wheelTargets} from './mac-paragraph-scroll.mjs';

const title=i=>'岸边'+i+'🌱';
const first=i=>'- * 波纹'+i+'🌙';
const second=i=>'  * 倒影'+i+'。';
const source='\ufeff'+Array.from({length:1100},(_,i)=>{
  const start=title(i)+'\r\n\r\n* * *\r\n\r\n'+first(i)+'\r\n'+second(i)+'\r\n\r\n';
  return start+'i'.repeat(3072-Buffer.byteLength(start)-4)+'\r\n\r\n';
}).join('')+'文末\n原样\r保留🌕';

export async function macCompactScroll(exercise){
  await exercise(source,async({p,key,open,check,disk,history,save})=>{
    await p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&paper.querySelector('.flow-run ul ul li'));
    const {pick,report,windows}=wheelTargets(p);
    const n=await pick(1,88,'ul ul li','波纹');
    await key.press('Meta+ArrowLeft');
    assert.deepEqual(await p.evaluate(()=>selection()),[4,4]);
    await key.press('Delete');
    const a=source.replace(first(n),first(n).replace('波',''));
    await check(source,a);await history();await check(source,source);
    await history(true);await check(source,a);await key.press('Escape');

    const m=await pick(1,175,'p','岸边');
    await key.press('Meta+ArrowRight');await key.press('Enter');await key.type('* * *');
    await key.press('Enter');await key.insertText('风🌿');
    const b=a.replace(title(m),title(m)+'\r\n\r\n* * \\*\r\n  * 风🌿');
    await check(source,b);await disk(source);
    const c=b.replace('风🌿','风');
    await save('liveSavePages',async()=>{await key.press('Backspace');await check(source,c)});
    await disk(b);await check(b,c);await history();await check(b,b);await history(true);await check(b,c);
    await key.press('Escape');

    const j=await pick(-1,51,'ul ul li','倒影');
    await key.press('Meta+ArrowRight');await key.press('Backspace');
    const d=c.replace(second(j),second(j).slice(0,-1));
    await check(b,d);assert.ok(windows.size>=3);
    await save('liveSavePages');await disk(d);await check(d,d);
    await history();await check(d,c);await disk(d);await save('liveSavePages');await disk(c);
    await history(true);await check(c,d);await save('liveSavePages');await disk(d);
    await open();await disk(d);await check(d,d);
    await p.waitForFunction(()=>!flow.reading&&!pageBusy&&paper.querySelector('.flow-run hr'));
    assert.equal(await p.locator('.flow-run ul ul li').first().textContent(),'波纹0🌙');
    console.log(JSON.stringify({...report(),bytes:Buffer.byteLength(d),sha256:createHash('sha256').update(d).digest('hex')}));
  });
}
