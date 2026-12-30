import {test} from './browser.mjs';
import {macStreamProse} from './helpers/mac-stream-prose.mjs';
import {macTextPoint} from './helpers/mac-text-point.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const picture='![月](./moon.png "Tide")',missing='![云](./cloud.png)';
  const text='### Upstream\n\n> :smile: '+picture+' and '+picture+' 月 '+missing+' noon\n\nSouth bank\n\n';
  const disk=s=>'\ufeff'+s.replaceAll('\n','\r\n');
  const {check,replace}=await macStreamProse(p,k,q,disk(text)+'x'.repeat(65536));
  const images=q('#paper :is(img[data-path],.image-missing)');
  const point=offset=>({page:0,offset});
  const reset=async()=>{
    await p.evaluate(async()=>{
      streamSelection.clear();draw();
      const c=document.createElement('canvas');c.width=54;c.height=28;
      receiveImage('./moon.png',c.toDataURL());receiveImage('./cloud.png',null,'无法载入');
      await Promise.all([...paper.querySelectorAll('img[data-path]')].map(img=>img.decode()));
    });
  };
  const edge=(index,right)=>images.nth(index).evaluate((img,right)=>{
    const r=img.getBoundingClientRect();
    return [r.left+r.width*(right ? .75 : .25),r.top+r.height/2];
  },right);
  for(const index of [1,2])for(const right of [false,true])for(const reverse of [false,true]){
    await reset();
    const from=right?'Upstream':'bank',token=index===1?picture:missing;
    const start=await macTextPoint(p,from,2),end=await edge(index,right);
    const x=text.indexOf(from)+2,y=text.lastIndexOf(token)+(right?token.length:0);
    const [a,b]=reverse?[y,x]:[x,y],lo=Math.min(a,b),hi=Math.max(a,b);
    await p.mouse.move(...(reverse?end:start));await p.mouse.down();
    await p.mouse.move(...(reverse?start:end),{steps:7});await p.mouse.up();
    const verify=()=>check(point(a),point(b),text.slice(lo,hi));
    await verify();
    await replace(disk(text.slice(0,lo)).length,disk(text.slice(0,hi)).length,reverse?'新月':'');
    await verify();
  }
  await reset();
  await p.mouse.move(...await macTextPoint(p,'Upstream',2));await p.mouse.down();
  await p.mouse.move(...await macTextPoint(p,'bank',2));
  await p.waitForFunction(()=>streamSelection.current?.preview);
  await images.first().evaluate(img=>img.alt='stale');
  await p.mouse.move(...await edge(1,true));await p.mouse.up();
  await k.press('Delete');
  assert.deepEqual(await p.evaluate(()=>[!!streamSelection.current,dirty,pageEdits.size]),[false,false,0]);
},{width:960,height:800});
