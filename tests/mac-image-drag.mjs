import {test} from './browser.mjs';
import {macTextPoint} from './helpers/mac-text-point.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const picture='![月](./moon.png "Tide")',missing='![云](./cloud.png)';
  const body='### Upstream\n\n> :smile: '+picture+' and '+picture+' 月 '+missing+' noon\n\nSouth bank\n\n';
  const images=q('#paper :is(img[data-path],.image-missing)');
  const edge=(index,right)=>images.nth(index).evaluate((img,right)=>{
    const r=img.getBoundingClientRect();
    return [r.left+r.width*(right ? .75 : .25),r.top+r.height/2];
  },right);
  const reset=async text=>p.evaluate(async text=>{
    syntaxFeatures.emoji=state.inline=true;
    loadFile({name:'河岸.md',text});
    const c=document.createElement('canvas');c.width=54;c.height=28;
    receiveImage('./moon.png',c.toDataURL());receiveImage('./cloud.png',null,'无法载入');
    await Promise.all([...paper.querySelectorAll('img[data-path]')].map(img=>img.decode()));
  },text);
  const drag=async(a,b)=>{
    await p.mouse.move(...a);await p.mouse.down();await p.mouse.move(...b,{steps:7});await p.mouse.up();
  };
  for(const dense of [false,true])for(const index of [1,2])for(const right of [false,true])for(const reverse of [false,true]){
    const source=body+(dense?'More\n\n'.repeat(4000):'');
    const raw=s=>'\ufeff'+s.replaceAll('\n','\r\n');
    await reset(raw(source));
    const from=right?'Upstream':'bank',token=index===1?picture:missing;
    const start=await macTextPoint(p,from,2),end=await edge(index,right);
    const x=body.indexOf(from)+2,y=body.lastIndexOf(token)+(right?token.length:0);
    const [a,b]=reverse?[y,x]:[x,y],lo=Math.min(a,b),hi=Math.max(a,b);
    const verify=async()=>assert.deepEqual(await p.evaluate(()=>{
      const f=active?.field;
      return f&&[active.start+f.selectionStart,active.start+f.selectionEnd,f.selectionDirection,
        !!active.block.macRange,f===document.activeElement,state.dense,dirty,
        [...active.node.querySelectorAll('.inline-typeset-image')].map(el=>el.classList.contains('mac-text-selection'))];
    }),[lo,hi,a<b?'forward':'backward',true,true,dense,false,[0,1,2].map(i=>right?i<=index:i>=index)],
      JSON.stringify({index,right,reverse,dense}));
    await drag(...(reverse?[end,start]:[start,end]));
    await verify();
    if(reverse)await k.insertText('新月');else await k.press('Backspace');
    const edited=source.slice(0,lo)+(reverse?'新月':'')+source.slice(hi);
    assert.ok(await p.evaluate(text=>serialized()===text,raw(edited)));
    await k.press('Meta+z');await verify();
    assert.ok(await p.evaluate(text=>serialized()===text,raw(source)));
  }
  // One changed occurrence invalidates the entire mapping, including
  // a second equal image. Do not fall back to the alt text as prose.
  await reset(body);
  await images.first().evaluate(img=>img.alt='stale');
  await drag(await macTextPoint(p,'Upstream',2),await edge(1,true));
  assert.ok(await p.evaluate(()=>!dirty&&!active));
  await reset(body);
  await p.mouse.click(...await edge(1,false));
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'月');
},{width:960,height:800});
