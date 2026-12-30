// RILLMARK_MAC_CHILD_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {wheelTargets} from './mac-paragraph-scroll.mjs';

const parent=i=>'- [ ] 岸'+i+'🌱';
const child=i=>'  - [x] 水纹'+i+'🌙';
const ordered=i=>'10. 水位'+i+'\r\n    1. 深度'+i+'。';
const source='\ufeff'+Array.from({length:1100},(_,i)=>{
  const start=parent(i)+'\r\n'+child(i)+'\r\n\r\n'+ordered(i)+'\r\n\r\n';
  return start+'i'.repeat(3072-Buffer.byteLength(start)-4)+'\r\n\r\n';
}).join('')+'文末\n原样\r保留🌕';

export async function macChildScroll(exercise){
  await exercise(source,async({p,key,open,check,disk,history,save})=>{
    const ready=()=>p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&paper.querySelector('.flow-run ul ul li'));
    await ready();
    const {pick,report,windows}=wheelTargets(p);
    const n=await pick(1,95,'ul ul li','水纹');
    await key.press('Meta+ArrowRight');await key.press('Enter');await key.press('Enter');
    const pending=source.replace(child(n),child(n)+'\r\n\r\n  ');
    await check(source,pending);
    await history();await check(source,source.replace(child(n),child(n)+'\r\n  - [ ] '));
    await history(true);await check(source,pending);
    assert.equal(await p.locator('.mac-list-follow .inline-caret').count(),1);
    await key.insertText('补记🌿');await key.press('Control+x');
    const a=source.replace(child(n),child(n)+'\r\n\r\n  补记🌿').replace(parent(n),parent(n).replace('[ ]','[x]'));
    await check(source,a);await disk(source);
    await key.press('Escape');

    const m=await pick(1,178,'ol ol li','深度');
    await key.press('Meta+ArrowRight');
    for(let i=0;i<3;i++)await key.press('Enter');
    await key.insertText('涨幅🌙');
    const b=a.replace(ordered(m),ordered(m)+'\r\n11. 涨幅🌙');
    await check(source,b);
    const c=b.replace('涨幅🌙','涨幅');
    await save('liveSavePages',async()=>{await key.press('Backspace');await check(source,c)});
    await disk(b);await check(b,c);await history();await check(b,b);
    await history(true);await check(b,c);await key.press('Escape');

    const j=await pick(-1,52,'ul ul li','水纹');
    await key.press('Meta+ArrowRight');await key.press('Enter');await key.press('Enter');
    await key.press('Backspace');await check(b,c);
    await key.press('Backspace');
    const d=c.replace(child(j),child(j).slice(0,-2));
    await check(b,d);assert.ok(windows.size>=3);
    await save('liveSavePages');await disk(d);await check(d,d);
    await history();await check(d,c);await disk(d);await save('liveSavePages');await disk(c);
    await history(true);await check(c,d);await save('liveSavePages');await disk(d);
    await open();await ready();await disk(d);await check(d,d);
    console.log(JSON.stringify({...report(),bytes:Buffer.byteLength(d),sha256:createHash('sha256').update(d).digest('hex')}));
  });
}
