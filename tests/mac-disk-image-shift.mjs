import {test} from './browser.mjs';
import {macStreamProse} from './helpers/mac-stream-prose.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const token='![月亮](./moon.png "Night")',missing='![云](./cloud.png)';
  const text='### Upstream\n\n> :smile: '+token+' and '+token+' 月亮 '+missing+' noon\n\nSouth bank\n\n';
  const disk=s=>'\ufeff'+s.replaceAll('\n','\r\n');
  const raw=disk(text)+'x'.repeat(65536);
  const {select,check,replace}=await macStreamProse(p,k,q,raw);
  await p.evaluate(async()=>{
    const c=document.createElement('canvas');c.width=54;c.height=28;
    receiveImage('./moon.png',c.toDataURL());
    receiveImage('./cloud.png',null,'图片不可用');
    await Promise.all([...paper.querySelectorAll('img[data-path]')].map(img=>img.decode()));
  });
  const point=offset=>({page:0,offset});
  const count=()=>q('#paper :is(img,.image-missing).span-selected').count();
  for(const picture of [token,missing])for(const left of [false,true]){
    const a=text.indexOf(left?'bank':'Upstream')+2,b=text.lastIndexOf(picture),end=b+picture.length;
    const from=left?end:b,to=left?b:end;
    const go=back=>k.press(back?'Shift+ArrowLeft':'Shift+ArrowRight');
    const verify=pos=>check(point(a),point(pos),text.slice(Math.min(a,pos),Math.max(a,pos)));
    await select(point(a),point(from));await verify(from);
    const initial=await count();
    await go(left);await verify(to);
    assert.equal(await count(),initial+1);
    await go(!left);await verify(from);
    assert.equal(await count(),initial);
    await go(left);await verify(to);
    await replace(disk(text.slice(0,Math.min(a,to))).length,disk(text.slice(0,Math.max(a,to))).length,left?'晨':'');
    await verify(to);
  }
  const a=text.indexOf('Upstream'),b=text.lastIndexOf(token);
  await select(point(a),point(b));
  await q('#paper img').first().evaluate(img=>img.alt='stale');
  await k.press('Shift+ArrowRight');
  await check(point(a),point(b),text.slice(a,b));
},{width:980,height:800});
