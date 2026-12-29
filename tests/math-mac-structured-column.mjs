import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const glyphs='甲乙丙🌙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥';
  const formula='$$\na+b+c+d+e+f+g+h\n$$';
  for(const prefix of ['### ','> ','- ','12. ','- [ ] ','> 先前\n>\n> ','- [x] 先前\n- [ ] ']){
    for(const up of [false,true]){
      const markers=up?prefix:prefix.split('\n').at(-1);
      const tail=!up&&prefix.includes('\n')?'\n'+prefix:'';
      const row=markers+glyphs+tail;
      const text=up?row+'\n\n'+formula:formula+'\n\n'+row;
      const positions=[];
      for(const step of [0,7,15]){
        const at=text.indexOf('a+b')+step;
        const want=await p.evaluate(({text,at,glyphs,up})=>{
          loadFile({name:'相邻段.md',text});draw(at);
          const ink=active.node.querySelector('.mac-tex-ink')?.firstChild;
          const range=document.createRange();
          const point=(node,i)=>{
            range.setStart(node,i);range.collapse(true);
            const rect=Array.from(range.getClientRects()).at(-1);
            return {x:rect.left,y:rect.top,i};
          };
          const walker=document.createTreeWalker(paper,NodeFilter.SHOW_TEXT);
          let body;
          while(walker.nextNode())if(walker.currentNode.data.includes(glyphs)){body=walker.currentNode;break}
          if(!body)throw Error('row missing');
          if(!ink)return;
          if(active.field.selectionStart===3)return 0;
          const x=point(ink,active.field.selectionStart).x;
          const start=body.data.indexOf(glyphs);
          const points=Array.from(new Intl.Segmenter().segment(glyphs),s=>point(body,start+s.index));
          points.push(point(body,start+glyphs.length));
          if(up)points.reverse();
          return points.filter(pt=>Math.abs(pt.y-points[0].y)<4)
            .sort((a,b)=>Math.abs(a.x-x)-Math.abs(b.x-x))[0].i-start;
        },{text,at,glyphs,up});
        await k.press(up?'ArrowUp':'ArrowDown');
        assert.equal(await f.inputValue(),row);
        const pos=await f.evaluate(el=>el.selectionStart);
        positions.push(pos);
        if(want!=null)assert.equal(pos,markers.length+want,JSON.stringify({prefix,step,up,want,pos}));
        assert.ok(pos>=markers.length&&pos<=markers.length+glyphs.length);
        await k.insertText('新');
        const offset=text.indexOf(glyphs)+pos-markers.length;
        assert.equal(await p.evaluate(()=>serialized()),text.slice(0,offset)+'新'+text.slice(offset));
        await k.press('Meta+z');
        assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
      }
      assert.ok(positions[0]<positions[1]&&positions[1]<positions[2],JSON.stringify({prefix,up,positions}));
    }
  }
});
