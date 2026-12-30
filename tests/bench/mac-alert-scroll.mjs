// RILLMARK_MAC_ALERT_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {wheelTargets} from './mac-paragraph-scroll.mjs';

const body=i=>'水位'+i+'🌱';
const line=i=>'岸边'+i+'。';
const source='\ufeff'+Array.from({length:1100},(_,i)=>{
  const start='> [!Note]\r\n>\r\n> '+body(i)+'\r\n\r\n'+line(i)+'\r\n\r\n';
  return start+'i'.repeat(3072-Buffer.byteLength(start)-4)+'\r\n\r\n';
}).join('')+'尾段\n保持\r分行🌕';

export async function macAlertScroll(exercise){
  await exercise(source,async({p,key,open,check,disk,history,save})=>{
    await p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&paper.querySelector('.flow-run .markdown-alert'));
    const {pick,report,windows}=wheelTargets(p);
    const activeBody=async at=>assert.deepEqual(await p.evaluate(()=>[
      !!active?.node.querySelector('.mac-structured .markdown-alert-title svg'),
      active.field===document.activeElement,...selection()]),[true,true,at,at]);
    const focus=async(direction,limit)=>{
      const i=await pick(direction,limit,'.markdown-alert p:last-child','水位');
      await key.press('Meta+ArrowLeft');await activeBody('> [!Note]\n>\n> '.length);
      return i;
    };
    const n=await focus(1,88);
    await key.insertText('实测');
    const a=source.replace(body(n),'实测'+body(n));
    await check(source,a);await history();await check(source,source);
    await history(true);await check(source,a);await key.press('Escape');

    const m=await pick(1,175,'p','岸边');
    await key.press('Meta+ArrowRight');await key.press('Enter');
    await key.type('> [!TIP]');
    const header='> [!TIP]',prefix=header+'\r\n>\r\n> ';
    const insert=text=>a.replace(line(m),line(m)+'\r\n\r\n'+text);
    await activeBody(header.length+5);await check(source,insert(prefix));
    await history();await check(source,insert(header));
    assert.deepEqual(await p.evaluate(()=>selection()),[header.length-1,header.length-1]);
    await history(true);await check(source,insert(prefix));await activeBody(header.length+5);
    await key.insertText('风速🌱');
    const b=insert(prefix+'风速🌱'),c=insert(prefix+'风速');
    await check(source,b);await disk(source);
    // Delay the Rust reply. The later deletion must still need a save.
    await save('liveSavePages',async()=>{await key.press('Backspace');await check(source,c)});
    await disk(b);await check(b,c);await history();await check(b,b);await history(true);await check(b,c);
    await key.press('Escape');

    const j=await focus(-1,51);
    await key.press('Delete');
    const d=c.replace(body(j),body(j).slice(1));
    await check(b,d);assert.ok(windows.size>=3);
    await save('liveSavePages');await disk(d);await check(d,d);
    await history();await check(d,c);await disk(d);await save('liveSavePages');await disk(c);
    await history(true);await check(c,d);await save('liveSavePages');await disk(d);
    await open();await disk(d);await check(d,d);
    console.log(JSON.stringify({...report(),bytes:Buffer.byteLength(d),sha256:createHash('sha256').update(d).digest('hex')}));
  });
}
