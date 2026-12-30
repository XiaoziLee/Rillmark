import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const letters='ABCDEFGHIJKLMNopqrstuvwxyz';
  for(const dense of [false,true])for(const up of [false,true]){
    for(const formula of ['\\(x_i^2+y_i^2\\)','$x_i^2+y_i^2$']){
      const line='abc '+formula+' end';
      const source=[letters,line,letters].join('\n\n')+(dense?'\n\nWater'.repeat(3500):'');
      const origin=up?letters.length+line.length+4:0;
      const begin=source.indexOf(formula),end=begin+formula.length;
      const columns=await p.evaluate(async({source,up})=>{
        state.inline=true;loadFile({text:source,name:'Position.md'});draw();
        paper.getBoundingClientRect();await document.fonts.ready;
        const node=blocks[up?2:0].node.querySelector('p').firstChild;
        const math=blocks[1].node.querySelector('math').getBoundingClientRect();
        const r=document.createRange();
        const xs=Array.from(node.data,(_,i)=>{
          r.setStart(node,i);r.collapse(true);return r.getBoundingClientRect().left;
        });
        return [.22,.78].map(t=>xs.reduce((best,x,i)=>
          Math.abs(x-math.left-t*math.width)<Math.abs(xs[best]-math.left-t*math.width)?i:best,0));
      },{source,up});
      assert.ok(columns[0]<columns[1]);
      for(const [i,column] of columns.entries()){
        const anchor=origin+column,focus=i?end:begin;
        const a=Math.min(anchor,focus),b=Math.max(anchor,focus);
        await p.evaluate(x=>draw(x),anchor);
        await k.press(up?'Shift+ArrowUp':'Shift+ArrowDown');
        const check=async()=>assert.deepEqual(await f.evaluate(el=>[
          active.start+el.selectionStart,active.start+el.selectionEnd,el.selectionDirection,
          active.node.querySelectorAll('math').length,
          !!active.node.querySelector('.mac-text-selection math'),!!state.dense,dirty
        ]),[a,b,up?'backward':'forward',1,up?!i:!!i,dense,false]);
        await check();await k.press('Backspace');
        const equal=text=>p.evaluate(s=>serialized()===s,text);
        assert.ok(await equal(source.slice(0,a)+source.slice(b)));
        await k.press('Meta+z');await check();assert.ok(await equal(source));
      }
    }
  }
},{width:830,height:760});
console.log('Shift Up and Down land on either edge of a typeset formula without cutting a delimiter');
