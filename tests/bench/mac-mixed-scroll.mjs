// RILLMARK_MAC_MIXED_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {wheelTargets} from './mac-paragraph-scroll.mjs';

const group=i=>'- **站点'+i+'**\r\n  1. 清晨🌙\r\n  2. 复查'+i+'。';
const joined=i=>'- **站点'+i+'**清晨🌙\r\n\r\n  2. 复查'+i+'。';
const tasks=i=>'8. 上游'+i+'。\r\n9. 流速'+i+'\r\n   - [x] 计时\r\n     1. 秒表\r\n10. 下游'+i+'。';
const shifted=i=>'8. 上游'+i+'。\r\n9. 桥🌿\r\n10. 流速'+i+'\r\n    - [x] 计时\r\n      1. 秒表\r\n11. 下游'+i+'。';
const years=i=>'> - **雨量'+i+'**\r\n>   2026. 记录';
const source='\ufeff'+Array.from({length:1100},(_,i)=>{
  const note=[group(i),tasks(i),years(i),''].join('\r\n\r\n');
  return note+'x'.repeat(3072-Buffer.byteLength(note)-4)+'\r\n\r\n';
}).join('')+'窗外\n原文\r不变🌱';

export async function macMixedScroll(exercise){
  await exercise(source,async({p,key,open,check,disk,history,save})=>{
    const ready=()=>p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&paper.querySelector('.flow-run ul ol li'));
    await ready();
    const {pick,report,windows}=wheelTargets(p);
    const n=await pick(1,72,'ul > li','站点','strong');
    await key.press('Meta+ArrowRight');await key.press('Delete');
    const a=source.replace(group(n),joined(n));await check(source,a);
    assert.equal(await p.locator('.mac-structured ul ol[start="2"] li').textContent(),'复查'+n+'。');
    await history();await check(source,source);await history(true);await check(source,a);
    await key.press('Escape');
    const m=await pick(1,135,'ol[start="8"] > li','上游');
    await key.press('Meta+ArrowRight');await key.press('Enter');await key.insertText('桥🌿');
    const b=a.replace(tasks(m),shifted(m));await check(source,b);
    assert.equal(await p.locator('.mac-structured ol ul ol li').textContent(),'秒表');
    const c=b.replace('桥🌿','桥');
    await save('liveSavePages',async()=>{await key.press('Backspace');await check(source,c)});
    await disk(b);await check(b,c);await history();await check(b,b);
    await history(true);await check(b,c);await key.press('Escape');

    const r=await pick(-1,45,'blockquote ul > li','雨量','strong');
    await key.press('Meta+ArrowRight');await key.press('Delete');
    const d=c.replace(years(r),years(r).replace('\r\n>   ',''));
    await check(b,d);await history();await check(b,c);
    await history(true);await check(b,d);await disk(b);
    await save('liveSavePages');await disk(d);await check(d,d);
    await open();await ready();await disk(d);await check(d,d);
    assert.equal(await pick(1,n,'ul ol[start="2"] > li','复查'),n);
    await key.press('Meta+ArrowRight');await key.press('Enter');
    const e=d.replace(joined(n),joined(n)+'\r\n  3. ');
    await check(d,e);await history();await check(d,d);await disk(d);
    assert.ok(windows.size>=3);
    console.log(JSON.stringify({...report(),bytes:Buffer.byteLength(d),sha256:createHash('sha256').update(d).digest('hex')}));
  });
}
