import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  for(const width of [850,345]){
    await p.setViewportSize({width,height:740});
    for(const up of [false,true]){
      const offsets=[];
      for(const n of [0,3,9]){
        const target='新字AB🌱乙丙丁戊己庚加上后文便于定位'.repeat(2);
        const expr='$$\nabcdefghi\n$$',source=up?target+'\n\n'+expr:expr+'\n\n'+target;
        const at=source.indexOf('abcdefghi')+n;
        await p.evaluate(({source,at})=>{loadFile({name:'位置.md',text:source});draw(at)},{source,at});
        // Use the real painted glyphs as a reference, independent of the
        // layout mirror used for keyboard navigation.
        const expected=await p.evaluate(up=>{
          const tex=active.node.querySelector('.mac-tex-ink')?.firstChild;
          if(!tex)return;
          const body=paper.querySelector('.block.paragraph > p').firstChild;
          const point=(node,i)=>{
            const r=document.createRange();r.setStart(node,i);r.collapse(true);
            const box=Array.from(r.getClientRects()).at(-1);return {x:box.left,y:box.top,i};
          };
          const x=point(tex,active.field.selectionStart).x;
          const points=Array.from(new Intl.Segmenter().segment(body.data),s=>point(body,s.index));
          points.push(point(body,body.length));if(up)points.reverse();
          return points.filter(pt=>Math.abs(pt.y-points[0].y)<5)
            .sort((a,b)=>Math.abs(a.x-x)-Math.abs(b.x-x))[0].i;
        },up);
        await k.press(up?'ArrowUp':'ArrowDown');
        assert.equal(await f.inputValue(),target);
        const actual=await f.evaluate(el=>el.selectionStart);offsets.push(actual);
        if(expected!=null)assert.equal(actual,expected,JSON.stringify({up,n,width,actual,expected}));
        await k.insertText('甲');
        assert.equal(await f.inputValue(),target.slice(0,actual)+'甲'+target.slice(actual));
        await k.press('Meta+z');assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[source,false]);
      }
      assert.ok(offsets[0]<offsets[1]&&offsets[1]<offsets[2],JSON.stringify(offsets));
    }
  }
});
console.log('Mac formula exits into the nearest visible prose grapheme in either direction on wide and wrapped lines');
