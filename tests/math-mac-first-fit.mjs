import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const text='$$\nE=\\frac{1}{2}mv^2+mgh=\\frac{1}{2}m(v_x^2+v_y^2)+mgh\n$$';
  const [cold,warm]=await p.evaluate(async text=>{
    const mathFont=Array.from(document.fonts).find(face=>face.family.includes('Latin Modern Math'));
    loadFile({name:'空稿.md',text:'第一段\n\n代码 \x60a+b\x60 只有文字'});
    if(mathFont.status!=='unloaded')throw Error('prose loaded math');
    const next=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    const measure=async first=>{
      // Force a small first-paint deadline before the local WOFF finishes.
      const schedule=window.requestAnimationFrame;
      let early;
      if(first)window.requestAnimationFrame=fn=>{
        if(fn.name==='fit'){early=fn;return 1}
        return schedule(fn);
      };
      try{
        loadFile({name:'动能公式.md',text});
        paper.getBoundingClientRect();
        early?.();
      }finally{window.requestAnimationFrame=schedule}
      await document.fonts.ready;
      for(let i=0;i<4;i++)await next();
      const math=paper.querySelector('math[display=block]'),box=math.parentElement;
      return [box.style.getPropertyValue('--mac-tex-fit'),box.scrollWidth-box.clientWidth,
        math.scrollWidth-math.clientWidth,mathFont.status,dirty,serialized()];
    };
    return [await measure(true),await measure(false)];
  },text);
  assert.ok(warm[0]);assert.deepEqual(warm.slice(1),[0,0,'loaded',false,text]);
  assert.deepEqual(cold,warm);
},{width:365,height:695});
console.log('A narrow Mac display measured before local fonts load converges to its warm-layout width');
