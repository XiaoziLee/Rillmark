import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const chunks=['### Morning on the river','A short paragraph about water','> Measuring the current',
    '- [x] Z','## Along the bank','The water flows into the lake'];
  const words=chunks.map(s=>s.replace(/^(?:#+ |> |- \[x\] )/,''));
  const arrow=back=>back?'Shift+ArrowUp':'Shift+ArrowDown';
  for(const dense of [false,true])for(const back of [false,true]){
    const before=dense?'River.\n\n'.repeat(30):'';
    const text=before+chunks.join('\n\n')+(dense?'\n\nWater.'.repeat(3450):'');
    const start=back?words.length-1:0,anchor=text.indexOf(words[start])+10;
    const stops=await p.evaluate(({text,anchor,words,dense})=>{
      loadFile({name:'Journey.md',text});draw(anchor);
      if(!!state.dense!==dense)return [];
      // The reader's intact blocks supply the reference positions for
      // the native caret, including headers and the checkbox's inset.
      const range=document.createRange();
      const distance=(word,x)=>{
        const walk=document.createTreeWalker(paper,NodeFilter.SHOW_TEXT);
        let node;
        while((node=walk.nextNode())&&!node.data.includes(word)){}
        if(!node)return null;
        const base=node.data.indexOf(word);
        let min=Infinity,best;
        for(let i=0;i<=word.length;i++){
          range.setStart(node,base+i);range.collapse(true);
          const d=Math.abs(range.getBoundingClientRect().left-x);
          if(d<min){min=d;best=i}
        }
        return text.indexOf(word)+best;
      };
      const at=active.field.selectionStart;
      const caret=projectedCaretBox(active.field);
      let x=caret?.left;
      if(!caret){
        const width=document.createElement('span');
        width.style.font=getComputedStyle(active.field).font;
        width.style.position='fixed';width.style.whiteSpace='pre';width.textContent=active.field.value.slice(0,at);
        document.body.append(width);
        x=active.field.getBoundingClientRect().left+width.getBoundingClientRect().width;
        width.remove();
      }
      return words.map(w=>anchor===text.indexOf(w)+10?
        anchor:distance(w,x));
    },{text,anchor,words,dense});
    assert.equal(stops.length,words.length);
    assert.ok(stops.every(Number.isInteger),JSON.stringify(stops));
    const check=async index=>{
      const pos=stops[index];
      const info=await f.evaluate(el=>[active.start+el.selectionStart,active.start+el.selectionEnd,
        el.selectionStart===el.selectionEnd?'':el.selectionDirection,!!active.node.querySelector('.mac-text-selection')]);
      assert.deepEqual(info,[Math.min(anchor,pos),Math.max(anchor,pos),
        anchor===pos?'':back?'backward':'forward',pos!==anchor],JSON.stringify({dense,back,index,stops}));
    };
    const step=back?-1:1;
    for(let i=start+step;words[i];i+=step){await k.press(arrow(back));await check(i)}
    for(let i=back?1:words.length-2;words[i];i-=step){await k.press(arrow(!back));await check(i)}
    for(let i=0;i<4;i++)await k.press(arrow(back));
    const dest=start+4*step,pos=stops[dest];
    await check(dest);await k.insertText('溪');
    const equals=s=>p.evaluate(expected=>serialized()===expected,s);
    assert.ok(await equals(text.slice(0,Math.min(anchor,pos))+'溪'+text.slice(Math.max(anchor,pos))));
    await k.press('Meta+z');await check(dest);assert.ok(await equals(text));
  }
},{width:820,height:880});
console.log('Shift Up and Down retain a preferred column across headings, quotes, tasks and virtual prose');
