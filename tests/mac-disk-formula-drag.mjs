import {test} from './browser.mjs';
import {macStreamProse} from './helpers/mac-stream-prose.mjs';
import {macTextPoint} from './helpers/mac-text-point.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const tokens=['\\(x_i^2+y_i^2\\)','$1+t$'];
  const text='### Upstream river\n\n> Tide :smile: '+tokens.join(' and ')+'\n\nBelow green banks\n\n';
  const disk=s=>'\ufeff'+s.replaceAll('\n','\r\n');
  const raw=disk(text)+'t'.repeat(65536);
  const {check,replace}=await macStreamProse(p,k,q,raw);
  const edge=(i,right)=>q('#paper math').nth(i).evaluate((m,right)=>{
    const r=m.getBoundingClientRect();
    return [r.left+(right ? .75 : .25)*r.width,r.top+r.height/2];
  },right);
  const point=offset=>({page:0,offset});
  const reset=()=>p.evaluate(()=>{streamSelection.clear();draw()});
  for(const [i,token] of tokens.entries())for(const back of [false,true])for(const right of [false,true]){
    await reset();
    const origin=back?'green':'Upstream',via=back?'Upstream':'green';
    const a=text.indexOf(origin)+2,b=text.indexOf(token)+(right?token.length:0);
    const start=await macTextPoint(p,origin,2),past=await macTextPoint(p,via,3);
    await p.mouse.move(...start);await p.mouse.down();await p.mouse.move(...past);
    await p.waitForFunction(()=>streamSelection.current?.preview);
    await p.mouse.move(...await edge(i,right));await p.mouse.up();
    const lo=Math.min(a,b),hi=Math.max(a,b);
    const verify=()=>check(point(a),point(b),text.slice(lo,hi));
    await verify();
    await replace(disk(text.slice(0,lo)).length,disk(text.slice(0,hi)).length,back?'岸🌱':'');
    await verify();
  }
  await reset();
  const first=await macTextPoint(p,'Upstream',2),past=await macTextPoint(p,'green',3);
  await p.mouse.move(...first);await p.mouse.down();await p.mouse.move(...past);
  await p.waitForFunction(()=>streamSelection.current?.preview);
  // A DOM replacement that cannot be verified must cancel the preview.
  await q('#paper math').first().evaluate(m=>m.setAttribute('data-changed','1'));
  await p.mouse.move(...await edge(0,true));await p.mouse.up();
  await k.press('Backspace');
  assert.deepEqual(await p.evaluate(()=>[!!streamSelection.current,dirty,pageEdits.size]),[false,false,0]);
},{width:830,height:760});
