// RILLMARK_MAC_STYLE_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {wheelTargets} from './mac-paragraph-scroll.mjs';

const title=(i,word='sunrise')=>'### 观察'+i+' 🌅 '+word;
const source='\ufeff'+Array.from({length:1100},(_,i)=>{
  const start=title(i)+'\r\n\r\n> 保留这段文字。\r\n\r\n';
  return start+'p'.repeat(3072-Buffer.byteLength(start)-4)+'\r\n\r\n';
}).join('')+'文末\n混合\r换行🌱';

export async function macStyleScroll(exercise){
  await exercise(source,async({p,key,open,check,disk,history,save})=>{
    const {pick,report,windows}=wheelTargets(p);
    const intoWord=async limit=>{
      const n=await pick(1,limit,'h3','观察');
      await key.press('Meta+ArrowRight');
      for(let i=0;i<3;i++)await key.press('ArrowLeft');
      return n;
    };
    const suffix=async value=>assert.ok(await p.evaluate(value=>{
      const f=active?.field;
      return f===document.activeElement&&f.selectionStart===f.selectionEnd&&f.value.slice(f.selectionStart).startsWith(value);
    },value),'expected to resume before '+value);
    await p.waitForFunction(()=>state.large&&!flow.reading&&paper.querySelector('.flow-run h3'));
    const a=await intoWord(88);await suffix('ise');
    await key.press('Meta+b');
    const styled=source.replace(title(a),title(a,'**sunrise**'));
    await check(source,styled);await suffix('ise**');
    await history();await check(source,source);await suffix('ise');
    await history(true);await check(source,styled);await suffix('ise**');
    await key.press('Escape');
    const b=await intoWord(185);await suffix('ise');
    await key.press('Meta+k');
    const linked=styled.replace(title(b),title(b,'[sunrise]()'));
    await check(source,linked);await suffix('ise]()');
    const deleted=linked.replace(title(b,'[sunrise]()'),title(b,'[sunise]()'));
    await save('liveSavePages',async()=>{await key.press('Backspace')});
    await disk(linked);await check(linked,deleted);await suffix('ise]()');
    await history();await check(linked,linked);await suffix('ise]()');
    await history();await check(linked,styled);await suffix('ise');
    await history(true);await check(linked,linked);await suffix('ise]()');
    await history(true);await check(linked,deleted);await suffix('ise]()');
    await key.insertText('晨');
    const edited=deleted.replace(title(b,'[sunise]()'),title(b,'[sun晨ise]()'));
    await check(linked,edited);await key.press('Escape');
    await pick(-1,81,'h3','观察');assert.ok(windows.size>=3);
    await save('liveSavePages');await disk(edited);await check(edited,edited);
    await history();await check(edited,deleted);await disk(edited);
    await history(true);await check(edited,edited);
    await open();await disk(edited);await check(edited,edited);
    console.log(JSON.stringify({...report(),bytes:Buffer.byteLength(edited),
      sha256:createHash('sha256').update(edited).digest('hex')}));
  });
}
