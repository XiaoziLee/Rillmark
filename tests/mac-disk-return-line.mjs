import {test} from './browser.mjs';
import {macWideRange} from './helpers/mac-wide-range.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const long='South bank below the bridge';
  const {start,check,change,away,n,head}=await macWideRange(p,k,q,['舟',long+' again']);
  for(const back of [false,true]){
    const a={page:back?n:0,offset:7},at=offset=>({page:back?0:n,offset});
    const quote=at(head.indexOf('Blue')),end=at(head.indexOf('lake')+4);
    const press=async(key,b)=>{
      await k.press(key);
      assert.ok(await p.evaluate(()=>streamSelection.current?.data?.records===priorRecords));
      await check(a,b);
    };
    await start(a,at(head.indexOf('sky')+1));
    await away();await press('Meta+Shift+ArrowLeft',quote);
    await away();await press('Meta+Shift+ArrowRight',end);
    await change(a,end,back?'':'潮水🌊');

    // Walk from a long paragraph through a short line. Scrolling
    // between steps must preserve the original preferred column.
    const one=at(head.indexOf(long)+17),two=at(head.indexOf('舟')+1),three=at(head.lastIndexOf(long)+17);
    await start(a,one);
    await away();await press('Shift+ArrowDown',two);
    await away();await press('Shift+ArrowDown',three);
    await away();await press('Shift+ArrowUp',two);
    await change(a,two,back?'晴':'');
  }
},{width:830,height:760});
