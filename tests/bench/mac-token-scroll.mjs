// RILLMARK_MAC_TOKENS_ONLY=1. Use the same Rust file peer as the GiB replay.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {wheelTargets} from './mac-paragraph-scroll.mjs';

const tick='\x60',code=s=>tick.repeat(2)+' '+s+' '+tick.repeat(2);
const derivative="f_i'(y)";
const line=(n,tex=derivative,body=tick)=>'站点'+n+' :joy: '+code(tick)+' 和 '+code(body)+
  '，比较 $'+derivative+'$ 与 $'+tex+'$。';
const source='\ufeff'+Array.from({length:1100},(_,i)=>{
  const start=line(i)+'\r\n\r\n';
  return start+'i'.repeat(3072-Buffer.byteLength(start)-4)+'\r\n\r\n';
}).join('')+'End\n保留\r末页🌙';

export async function macTokenScroll(exercise){
  await exercise(source,async({p,key,open,check,disk,history,save})=>{
    await p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&paper.querySelector('.flow-run .rm-prime'));
    const {pick,report,windows}=wheelTargets(p);
    const selection=()=>p.evaluate(()=>{
      const el=active.field;
      return [el.selectionStart,el.value.slice(el.selectionStart,el.selectionEnd),el===document.activeElement];
    });
    const n=await pick(1,84,'p','站点');
    await key.press('Meta+ArrowLeft');
    assert.deepEqual(await selection(),[0,'',true]);
    await p.evaluate(()=>{window.pair=[...active.node.querySelectorAll('.inline-sheet .rm-prime')]});
    await key.insertText('晨🌊 ');
    assert.ok(await p.evaluate(()=>pair.length===2&&pair.every(node=>node.isConnected)));
    const a=source.replace(line(n),'晨🌊 '+line(n));
    await check(source,a);
    await p.locator('.inline-sheet .rm-prime').nth(1).click();
    const at=('晨🌊 '+line(n)).lastIndexOf(derivative);
    assert.deepEqual(await selection(),[at,derivative,true]);
    await key.insertText('v^2');
    const b=a.replace(line(n),line(n,'v^2'));
    await check(source,b);await history();await check(source,a);
    assert.deepEqual(await selection(),[at,derivative,true]);
    await history(true);await check(source,b);await key.press('Escape');

    const m=await pick(1,176,'p','站点','code:nth-of-type(2)');
    const body=line(m).lastIndexOf(code(tick))+3;
    assert.ok([body,body+1].includes((await selection())[0]));
    await p.evaluate(i=>active.field.setSelectionRange(i,i+1,'backward'),body);
    await key.press('Backspace');
    const cut=b.replace(line(m),line(m,derivative,''));
    await check(source,cut);await history();await check(source,b);
    assert.deepEqual(await selection(),[body,tick,true]);
    await key.insertText('β');
    const c=b.replace(line(m),line(m,derivative,'β'));
    await check(source,c);await key.press('Escape');

    const j=await pick(-1,48,'p','站点');
    await key.press('Meta+ArrowRight');await key.type(' :smi');
    await p.locator('#emoji-list [title=":smile:"]').waitFor();
    await key.press('Enter');
    const d=c.replace(line(j),line(j)+' :smile:');
    await check(source,d);await disk(source);
    assert.deepEqual(await p.locator('.inline-sheet .inline-alias').allTextContents(),['😂','😄']);
    const e=d.replace(line(j)+' :smile:',line(j)+' :smile:暮');
    await save('liveSavePages',async()=>{
      await key.insertText('暮');await check(source,e);
    });
    await disk(d);await check(d,e);await history();await check(d,d);
    await history(true);await check(d,e);await save('liveSavePages');
    await disk(e);await check(e,e);await open();await check(e,e);await disk(e);
    assert.ok(windows.size>=3);
    console.log(JSON.stringify({...report(),bytes:Buffer.byteLength(e),sha256:createHash('sha256').update(e).digest('hex')}));
  });
}
