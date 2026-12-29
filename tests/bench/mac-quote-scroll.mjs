// RILLMARK_MAC_QUOTE_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {wheelTargets} from './mac-paragraph-scroll.mjs';

const title=n=>'> ### 溪边'+n+'🌙';
const items=n=>'> - [x] 采样'+n+'\r\n> - [ ] 复测'+n;
const source='\ufeff'+Array.from({length:1100},(_,i)=>{
  const start=title(i)+'\r\n>\r\n'+items(i)+'\r\n>\r\n> 记下天气\r\n\r\n';
  return start+'i'.repeat(3072-Buffer.byteLength(start)-4)+'\r\n\r\n';
}).join('')+'文末\n保留\r混合换行🍂';

export async function macQuoteScroll(exercise){
  await exercise(source,async({p,key,open,check,disk,history,save})=>{
    await p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&paper.querySelector('.flow-run blockquote h3'));
    const {pick,windows,report}=wheelTargets(p);
    let base=source;
    const commit=async text=>{
      await save('liveSavePages');await disk(text);base=text;await check(base,text);
    };
    const n=await pick(1,88,'blockquote h3','溪边');
    await key.press('Meta+ArrowRight');await key.press('ArrowLeft');
    await key.press('Enter');
    const split=source.replace(title(n),'> ### 溪边'+n+'\r\n>\r\n> ### 🌙');
    await check(base,split);await history();await check(base,source);
    await history(true);await check(base,split);
    await key.insertText('傍晚');
    const a=split.replace('> ### 🌙','> ### 傍晚🌙');
    await check(base,a);await key.press('Escape');

    const m=await pick(1,175,'blockquote li:last-child','复测');
    await key.press('Meta+ArrowLeft');await key.press('Backspace');
    const soft=a.replace(items(m),'> - [x] 采样'+m+'\r\n>\r\n>   复测'+m);
    await check(base,soft);
    await key.press('Backspace');
    const joined=a.replace(items(m),'> - [x] 采样'+m+'复测'+m);
    await check(base,joined);
    await history();await check(base,soft);await history();await check(base,a);
    await key.press('Control+x');
    const b=a.replace(items(m),items(m).replace('[ ]','[x]'));
    await check(base,b);await key.press('Escape');

    const j=await pick(-1,51,'blockquote li:first-child','采样');
    await key.press('Meta+ArrowRight');await key.press('Delete');
    const c=b.replace(items(j),'> - [x] 采样'+j+'复测'+j);
    await check(base,c);
    assert.ok(windows.size>=3);
    await disk(source);await commit(c);
    await history();await check(base,b);await disk(c);await commit(b);
    await history(true);await check(base,c);await disk(b);await commit(c);
    await open();await disk(c);await check(c,c);
    console.log(JSON.stringify({...report(),bytes:Buffer.byteLength(c),sha256:createHash('sha256').update(c).digest('hex')}));
  });
}
