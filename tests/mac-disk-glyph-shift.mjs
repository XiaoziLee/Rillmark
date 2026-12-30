import {test} from './browser.mjs';
import {macStreamProse} from './helpers/mac-stream-prose.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const tokens=['\\(x_i^2+y_i^2\\)','$\\frac{1}{t}$','&#x1F30A;',':smile:','\\*','...'];
  const line='> 水 :joy: '+tokens.join(' test ')+' 末尾 `$x$`';
  const text='### North\n\n'+line+'\n\nSouth bank\n\n';
  const disk=s=>'\ufeff'+s.replaceAll('\n','\r\n');
  const raw=disk(text)+'t'.repeat(65536);
  const {select,check,replace}=await macStreamProse(p,k,q,raw);
  const point=offset=>({page:0,offset});
  const move=left=>k.press(left?'Shift+ArrowLeft':'Shift+ArrowRight');
  for(const token of tokens)for(const back of [true,false]){
    const a=text.indexOf(token),b=a+token.length;
    const fixed=back?text.indexOf('bank'):text.indexOf('North')+2;
    const edge=back?b:a,dest=back?a:b;
    const verify=pos=>check(point(fixed),point(pos),text.slice(Math.min(fixed,pos),Math.max(fixed,pos)));
    await select(point(fixed),point(edge));await verify(edge);
    await move(back);await verify(dest);
    await move(!back);await verify(edge);await move(back);
    const from=Math.min(fixed,dest),to=Math.max(fixed,dest);
    await replace(disk(text.slice(0,from)).length,disk(text.slice(0,to)).length,back?'':'舟🌱');
    await verify(dest);
  }
  const x=text.indexOf('$x$');
  await select(point(6),point(x));await move(false);
  assert.equal(await p.evaluate(()=>streamSelection.current.focus.offset),x+1,'literal code');
},{width:930,height:760});
console.log('A Mac disk Shift range steps over complete painted glyphs and equations but preserves literal code');
