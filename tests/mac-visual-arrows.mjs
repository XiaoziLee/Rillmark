import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const letters='甲乙丙丁戊己庚辛壬癸子丑寅';
  const open=(text,at)=>p.evaluate(({text,at})=>{loadFile({name:'相邻段.md',text});draw(at)},{text,at});
  const snapshot=()=>f.evaluate(el=>[active.start,el.selectionStart,el.selectionEnd,document.activeElement===el,dirty]);
  const check=async(start,at,msg)=>assert.deepEqual(await snapshot(),[start,at,at,true,false],msg);
  const edit=async(text,at)=>{
    await k.insertText('Ω');
    assert.equal(await p.evaluate(()=>serialized()),text.slice(0,at)+'Ω'+text.slice(at));
    await k.press('Meta+z');assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  };
  const rich='甲**乙丙**'+letters.slice(3),link='甲[乙丙](#丁戊己)丁戊己';
  for(const up of [true,false]){
    const move=()=>k.press(up?'ArrowUp':'ArrowDown');
    for(const [row,col,at] of [[rich,6,10],[rich,2,4],[rich,1,3],[rich,3,7],[link,5,link.length-1],
        ['甲~~乙丙~~'+letters.slice(3),7,11],['甲[乙丙](https://example.org/'+'x'.repeat(120)+')丁戊己',6,-1]]){
      const pos=at<0?row.length:at;
      const text=[letters,row,letters].join('\n\n'),end=text.length-letters.length,mid=letters.length+2;
      await open(text,(up?end:0)+col);await move();await check(mid,pos,row);await edit(text,mid+pos);
      await open(text,(up?end:0)+col);await move();await move();await check(up?0:end,col,row);
      if(pos>=row.indexOf('丁')&&col>=5){
        await open(text,mid+pos);await move();await check(up?0:end,col,row);
      }
    }
    for(const prefix of ['### ','> ','- [ ] ','12. ']){
      const text=[letters,prefix+letters,letters].join('\n\n'),end=text.length-letters.length;
      const col=6;
      const expected=await p.evaluate(({text,letters,up,col,end})=>{
        loadFile({name:'相邻段.md',text});
        const point=(block,i)=>{
          const it=document.createTreeWalker(block.node,NodeFilter.SHOW_TEXT);
          while(it.nextNode()){
            const n=it.currentNode,at=n.data.indexOf(letters);
            if(at===-1)continue;
            const r=document.createRange();r.setStart(n,at+i);r.collapse(true);
            return r.getBoundingClientRect().left;
          }
          throw Error('missing text');
        };
        const x=point(blocks[up?2:0],col);
        const pick=Array.from({length:letters.length+1},(_,i)=>({i,d:Math.abs(point(blocks[1],i)-x)}))
          .sort((a,b)=>a.d-b.d)[0].i;
        draw((up?end:0)+col);
        return pick;
      },{text,letters,up,col,end});
      assert.ok(expected<col);
      await move();await check(letters.length+2,prefix.length+expected,prefix);
      await move();await check(up?0:end,col,prefix);
    }
  }
});
console.log('Mac Up and Down use the painted column through styled prose, links, titles, quotes and tasks');
