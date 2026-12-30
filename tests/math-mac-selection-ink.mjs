import {test} from './browser.mjs';
import assert from 'node:assert/strict';

// Measure real pixels at both extremities of the fraction. A selection
// on the outer inline span covers only the middle line of this box.
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const tex='\\(\\frac{\\pi\\sqrt{L/g}}{2}\\)';
  const text='One more swing\n\nAn interval of '+tex+' seconds.\n\nRelease the pendulum.';
  for(const scheme of ['light','dark']){
    await p.emulateMedia({colorScheme:scheme});
    await p.evaluate(text=>{
      state.inline=true;loadFile({name:'Swing.md',text});draw();
    },text);
    const box=q('#paper mfrac');
    const before=await box.boundingBox();
    await p.evaluate(([a,b])=>draw(a,b,{still:true,keepRange:true,direction:'backward'}),
      [text.indexOf(tex),text.indexOf('pendulum')]);
    const after=await box.boundingBox();
    for(const key of ['x','y','width','height'])assert.ok(Math.abs(before[key]-after[key])<.5,key);
    assert.equal(await q('.inline-typeset-math.mac-text-selection math').count(),1);
    const png=await box.screenshot({scale:'css',animations:'disabled'});
    const bands=await p.evaluate(async url=>{
      const img=new Image();img.src=url;await img.decode();
      const c=document.createElement('canvas'),w=c.width=img.width,h=c.height=img.height;
      const g=c.getContext('2d');g.drawImage(img,0,0);
      const pixels=g.getImageData(0,0,w,h).data;
      return [2,Math.floor(h/2),h-3].map(y=>{
        let blue=0;
        for(let x=1;x<w-1;x++){
          const i=4*(y*w+x);
          if(pixels[i+2]-pixels[i]>25)blue++;
        }
        return blue/w;
      });
    },'data:image/png;base64,'+png.toString('base64'));
    assert.ok(bands.every(value=>value>.45),JSON.stringify({scheme,bands}));
    assert.ok(await p.evaluate(text=>serialized()===text&&!dirty,text));
  }
});
