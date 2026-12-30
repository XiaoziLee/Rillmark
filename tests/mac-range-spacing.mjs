import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const source='Overture\n\nA river flows \\(\\frac{\\pi\\sqrt{L/g}}{2}\\) past the bank.\n\n'+
    '## Chapter two\n\n### First bridge\n\n#### Crossing\n\n- [x] Take the ferry\n\nFinal paragraph';
  const measure=()=>p.evaluate(async()=>{
    await document.fonts.ready;
    const rows=Array.from(paper.querySelectorAll('mfrac,h2,h3,h4,li,p')).filter(el=>!el.closest('li p')).slice(0,7);
    return rows.map(el=>{
      const r=el.getBoundingClientRect();
      return [el.localName,r.left,r.top,r.height];
    });
  });
  for(const dense of [false,true])for(const spacing of ['normal','tight','loose']){
    const text=source+(dense?'\n\nLow hills'.repeat(3500):'');
    await p.evaluate(({spacing,text})=>{
      document.documentElement.dataset.spacing=spacing;
      state.inline=true;loadFile({name:'Ferry.md',text});draw();
    },{spacing,text});
    const initial=await measure();
    assert.ok(initial.some(([tag])=>tag==='mfrac')&&initial.some(([tag])=>tag==='li'));
    for(const start of ['river','Chapter','First']){
      const a=text.indexOf(start),b=text.indexOf('ferry')+3;
      await p.evaluate(({a,b})=>draw(a,b,{still:true,keepRange:true,direction:'backward'}),{a,b});
      assert.equal(await q('.mac-range').count(),1);
      const selected=await measure();
      assert.deepEqual(selected.map(x=>x[0]),initial.map(x=>x[0]));
      for(const [i,group] of selected.entries())for(const j of [1,2,3])
        assert.ok(Math.abs(group[j]-initial[i][j])<.5,JSON.stringify({spacing,dense,start,initial,selected}));
      await p.evaluate(()=>draw());
    }
    assert.ok(await p.evaluate(text=>serialized()===text&&!dirty,text));
  }
},{width:950,height:870});
