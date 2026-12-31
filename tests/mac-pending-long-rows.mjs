import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {coldEdge} from './helpers/mac-cold-edge.mjs';
import {startPreedit} from './helpers/preedit.mjs';

await test(async(p,k,f,q)=>{
  const open=await coldEdge(p,q);
  let id=0;
  for(const format of ['list','quote','paragraph','line']){
    const kind=format==='line'?'paragraph':format;
    const tail=Array.from({length:960},(_,i)=>
      (kind==='list'?(i?1:37)+'. ':kind==='quote'?'> ':'')+`River ${i} **light** 🌿`).join(format==='line'?' ':'\n')+'\n\nEnd';
    const cut=await p.evaluate(text=>call({op:'streamRanges',text,first:true,last:true,
      action:'viewport',inline:state.inline,limit:4096}).ranges[1].end,tail);
    for(const mode of ['range','early','preedit','boundary']){
      const at=mode==='boundary'?tail.lastIndexOf('River',cut-6):tail.indexOf('River 345 ');
      const end=mode==='boundary'?tail.indexOf('River',cut)+5:at+5;
      const selected=tail.slice(at,end);
      if(mode==='boundary')assert.ok(at<cut&&end>cut);
      const range=mode==='range'||mode==='boundary';
      await open(tail,id++);
      await p.evaluate(async({at,end})=>{
        await flow.jump({page:39,offset:at},{page:39,offset:end},true,()=>true,
          {keepRange:true,direction:'backward'});
        window.original=active.field;
      },{at,end});
      await p.waitForFunction(()=>indexReply&&!flow.reading&&paper.hasAttribute('data-context-pending'));
      const value=()=>f.evaluate(el=>[el.value.slice(...selection()),el.selectionDirection]);
      assert.deepEqual(await value(),[selected,'backward']);
      const ime=mode==='preedit'&&await startPreedit(p);
      if(mode==='early')await k.insertText('映🌊');
      if(ime)await ime.compose('ying');
      const y=await p.evaluate(()=>caretY(active.field));
      const before=await p.evaluate(()=>{
        const snapshot=[flow.cursor(),flow.cursor(true),state.text,[...pageEdits]];
        indexReply();return snapshot;
      });
      if(ime){
        await p.waitForFunction(()=>flow.cachedContext(flow.store.pieces[0].page));
        assert.ok(await p.evaluate(()=>composing&&active.field===original&&
          document.activeElement===original&&active.block.kind==='context-pending'));
        await ime.commit('映🌊');
      }
      await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending')||active?.contextChecked);
      assert.deepEqual(await p.evaluate(()=>[paper.hasAttribute('data-context-pending'),
        active.field===original,document.activeElement===original,active.block.kind,
        !!active.node.querySelector('.inline-sheet strong'),
        active.field.value===state.text.slice(active.start,active.end)]),
        [false,true,true,kind,true,true],kind+' '+mode);
      if(!ime)assert.ok(Math.abs(await p.evaluate(()=>caretY(active.field))-y)<3,format+' '+mode+' caret');
      if(!ime)assert.deepEqual(await p.evaluate(()=>[flow.cursor(),flow.cursor(true),state.text,[...pageEdits]]),before);
      if(range)assert.deepEqual(await value(),[selected,'backward']);
      const check=async word=>assert.ok(await p.evaluate(t=>state.text.endsWith(t),
        tail.slice(0,at)+word+tail.slice(end)),kind+' '+mode+' '+word);
      await check(range?selected:'映🌊');
      await k.insertText('柳');
      await check(range?'柳':'映🌊柳');
      if(range){
        await k.press('Meta+z');
        await p.waitForFunction(t=>!dirty&&state.text.endsWith(t),tail);
      }
    }
  }
});
console.log('Long lists, quotes and paragraphs recover after a cold seek with the same reverse selection, early input or IME field');
