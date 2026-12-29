import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const check=async(raw,pos,changed=true)=>assert.deepEqual(await f.evaluate(el=>[
    serialized(),active.start+el.selectionStart,dirty]),[raw,pos,changed]);
  for(const [text,at,result,where] of [
    ['9. 第一项\n10. 第二项\n11. 第三项',14,'9. 第一项\n10. 第二项\n11. \n12. 第三项',19],
    ['1. 甲\n2. 乙\n3. 丙',8,'1. 甲\n2. \n3. 乙\n4. 丙',12],
    ['1) 晨🌅光\n2) 夜\n3) 晚',6,'1) 晨🌅\n2) 光\n3) 夜\n4) 晚',10],
    ['8. 甲\n9. 乙\n   说明\n10. 丙',4,'8. 甲\n9. \n10. 乙\n    说明\n11. 丙',8],
    ['1. 甲\n2. 乙\n9. 留下',4,'1. 甲\n2. \n3. 乙\n9. 留下',8],
    ['1. 晨\n1. 夜\n1. 晚',4,'1. 晨\n2. \n1. 夜\n1. 晚',8],
    ['1. 甲\n   晨\n2. 乙',9,'1. 甲\n   晨\n2. \n3. 乙',13],
    ['1. 甲\n  1. 子\n  2. 孙\n2. 乙',11,'1. 甲\n  1. 子\n  2. \n  3. 孙\n2. 乙',17],
  ]){
    await p.evaluate(({text,at})=>{loadFile({name:'顺序.md',text});draw(at)},{text,at});
    await k.press('Enter');await check(result,where);
    assert.equal(await q('.mac-structured ol li').count(),result.split('\n').filter(line=>/^\s*\d/.test(line)).length);
    await k.press('Meta+z');await check(text,at,false);
    await k.press('Meta+Shift+z');await check(result,where);
    await k.insertText('新');await check(result.slice(0,where)+'新'+result.slice(where),where+1);
    await k.press('Meta+/');assert.equal(await f.inputValue(),result.slice(0,where)+'新'+result.slice(where));
  }
});
console.log('Mac Return updates consecutive numbers, respects restarts and child sequences, and realigns soft lines at 10');
