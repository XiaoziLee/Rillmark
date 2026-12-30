import {test} from './browser.mjs';
import {macWideRange} from './helpers/mac-wide-range.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const tokens=['\\(x_i^2+y_i^2\\)',':smile:','&#x1F30A;','\\*','...','🌤️'];
  const {start,check,change,n,head,away}=await macWideRange(p,k,q,
    ['> 早晨 '+tokens.join(' near ')+' and `$x$`']);
  // The focus is in the middle of the document. A backward clipboard
  // starts on page n, but the reader parsed this formula from page n-1.
  const fixed={page:n+1,offset:27000},begin={page:n,offset:head.indexOf(tokens[0])};
  const end={page:n,offset:begin.offset+tokens[0].length};
  await start(fixed,end);await away();
  assert.ok(await p.evaluate(n=>!!flow.cachedContext(n-1)&&!flow.cachedContext(n),n));
  await k.press('Shift+ArrowLeft');await check(fixed,begin);
  await away();await k.press('Meta+Shift+ArrowLeft');
  const quote={page:n,offset:head.indexOf('早晨')};
  await check(fixed,quote);await change(fixed,quote,'清晨');
  for(const back of [false,true]){
    const a={page:back?n:0,offset:7},at=offset=>({page:back?0:n,offset});
    const key='Shift+Arrow'+(back?'Left':'Right');
    for(const token of [...tokens,'$x$','\n\n- [x] ']){
      const offset=head.indexOf(token);
      assert.ok(offset>0);
      const b=at(offset+(back?token.length:0));
      const step=token==='$x$'?1:token.length;
      const to=at(b.offset+(back?-step:step));
      await start(a,b);await away();
      await k.press(key);
      assert.ok(await p.evaluate(()=>streamSelection.current?.data?.records===priorRecords));
      await check(a,to);
      if(token===tokens[0]||token.includes('[x]'))await change(a,to,back?'晴🌱':'');
    }
  }
},{width:830,height:760});
