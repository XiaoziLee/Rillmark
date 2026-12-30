import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const rows=['> ### Heading for the river','> Water moves slowly along',
    '> - [x] Swim across the bridge','> - [ ] z','> - Write down the level',
    '> > A second bank downstream','> > ### Another heading','> Water returns to the lake'];
  const words=rows.map(s=>s.replace(/^(?:> )+(?:### |- (?:\[[ x]\] )?)?/,''));
  const text=rows.join('\n>\n');
  for(const back of [false,true]){
    const start=back?rows.length-1:0,anchor=text.indexOf(words[start])+10;
    // Compare the moving endpoint with each row's actual glyphs, even
    // across different heading sizes, list insets and a one-letter task.
    const stops=await p.evaluate(({anchor,text,words})=>{
      loadFile({name:'Column.md',text});draw(anchor);
      const x=projectedCaretBox(active.field).left,range=document.createRange();
      return words.map(word=>{
        const walk=document.createTreeWalker(active.node.querySelector('blockquote'),NodeFilter.SHOW_TEXT);
        let n;
        while((n=walk.nextNode())&&!word.startsWith(n.data)){}
        if(!n||n.data!==word)return;
        let best=0,distance=Infinity;
        for(let i=0;i<=n.length;i++){
          range.setStart(n,i);range.collapse(true);
          const delta=Math.abs(range.getBoundingClientRect().left-x);
          if(delta<distance){best=i;distance=delta}
        }
        return text.indexOf(word)+best;
      });
    },{anchor,text,words});
    stops[start]=anchor;
    assert.ok(stops.every(Number.isInteger),JSON.stringify(stops));
    const check=async i=>{
      const pos=stops[i];
      assert.deepEqual(await f.evaluate(el=>[active.start+el.selectionStart,active.start+el.selectionEnd,
        el.selectionStart===el.selectionEnd?'':el.selectionDirection,
        !!active.node.querySelector('.mac-structured blockquote')]),
      [Math.min(anchor,pos),Math.max(anchor,pos),pos===anchor?'':back?'backward':'forward',true],rows[i]);
    };
    const step=back?-1:1;
    for(let i=start+step;rows[i];i+=step){await k.press(back?'Shift+ArrowUp':'Shift+ArrowDown');await check(i)}
    for(let i=back?1:rows.length-2;rows[i];i-=step){await k.press(back?'Shift+ArrowDown':'Shift+ArrowUp');await check(i)}
    for(let i=1;i<=3;i++)await k.press(back?'Shift+ArrowUp':'Shift+ArrowDown');
    const pos=stops[start+3*step];
    await k.press('Backspace');
    assert.equal(await p.evaluate(()=>serialized()),text.slice(0,Math.min(pos,anchor))+text.slice(Math.max(pos,anchor)));
    await k.press('Meta+z');await check(start+3*step);
    assert.equal(await p.evaluate(()=>serialized()),text);
  }
},{width:890,height:800});
console.log('Shift vertical selection follows the painted column across nested quote styles and short tasks');
