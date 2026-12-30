import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  for(const prefix of ['','> ','> > ']){
    const first=prefix+'8. 起🌙';
    const block=rows=>[first,...rows.map(line=>prefix+line)].join('\n');
    const base=block(['9. 河流','   - [x] 水面','     1. 水温','     2. 流速','10. 回家']);
    const added=block(['9. ','10. 河流','    - [x] 水面','      1. 水温','      2. 流速','11. 回家']);
    const at=first.length,next=at+prefix.length+4;
    const file=text=>'\ufeff'+text.replaceAll('\n','\r\n')+'\r\n\r\n尾声';
    const check=async(text,pos)=>assert.deepEqual(await f.evaluate(el=>[
      serialized(),active.start+el.selectionStart,active.start+el.selectionEnd,
      document.activeElement===el,dirty]),[file(text),pos,pos,true,text!==base]);
    const tree=async n=>{
      assert.equal(await q('ol[start="8"] > li').count(),n);
      assert.equal(await q('ol[start="8"] > li > ul > li > input:checked').count(),1);
      assert.deepEqual(await q('ol ul ol > li').allTextContents(),['水温','流速']);
    };
    await p.evaluate(({text,at})=>{loadFile({name:'水温.md',text});draw(at)},{text:file(base),at});
    await check(base,at);await tree(3);
    await k.press('Enter');await check(added,next);await tree(4);
    await k.press('Meta+z');await check(base,at);await tree(3);
    await k.press('Meta+Shift+z');await check(added,next);await tree(4);
    await k.insertText('桥');await check(added.replace('9. ','9. 桥'),next+1);
    await k.press('Escape');await tree(4);
    await p.evaluate(at=>draw(at),at);await k.press('Delete');
    await check(base.replace('起🌙','起🌙桥'),at);await tree(3);
    await k.press('Meta+z');await check(added.replace('9. ','9. 桥'),at);
    await k.press('Escape');await tree(4);
  }
});
console.log('A 9-to-10 return keeps a checked child and both grandchildren in place through deletion and undo');
