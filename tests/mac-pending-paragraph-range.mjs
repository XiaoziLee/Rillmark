import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {coldEdge} from './helpers/mac-cold-edge.mjs';

await test(async(p,k,f,q)=>{
  const open=await coldEdge(p,q);
  for(const [i,early] of [false,true,false,true].entries()){
    const title='### River 🌊',label=i>=2?'- [ ] ':'',prefix='Monday\n\n'.repeat(i%2?31:6);
    const tail=prefix+title+'\n\n'+label+'Lake *light*\n\nAfter';
    const left=prefix.length+title.length,right=left+2+label.length;
    await open(tail,i);
    await p.evaluate(async({left,right})=>{
      await flow.jump({page:39,offset:left},{page:39,offset:right},true,()=>true,
        {keepRange:true,direction:'backward'});
      window.startingField=active.field;
    },{left,right});
    await p.waitForFunction(()=>indexReply&&!flow.reading&&paper.hasAttribute('data-context-pending'));
    assert.deepEqual(await f.evaluate(el=>[el.value.slice(...selection()),el.selectionDirection,
      !!active.node.querySelector('.inline-sheet')]),['\n\n'+label,'backward',false]);
    if(early)await k.insertText('映');
    const before=await p.evaluate(()=>{
      const snapshot=[flow.cursor(),flow.cursor(true),state.text,[...pageEdits]];
      indexReply();return snapshot;
    });
    await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending')||active?.contextChecked);
    assert.deepEqual(await p.evaluate(()=>[paper.hasAttribute('data-context-pending'),
      active.field===startingField,document.activeElement===startingField,
      !!active.node.querySelector('.inline-sheet h3'),!!active.node.querySelector('.inline-sheet em'),
      flow.cursor(),flow.cursor(true),state.text,[...pageEdits]]),
      [false,true,true,true,true,...before]);
    if(early){
      assert.ok(await p.evaluate(t=>state.text.endsWith(t),tail.slice(0,left)+'映'+tail.slice(right)));
      await k.insertText('照');
      assert.ok(await p.evaluate(t=>state.text.endsWith(t),tail.slice(0,left)+'映照'+tail.slice(right)));
    }else{
      assert.deepEqual(await f.evaluate(el=>[el.value.slice(...selection()),el.selectionDirection,
        !!active.node.querySelector('.mac-live-task')]),['\n\n'+label,'backward',!!label]);
      await k.press('Backspace');
      assert.ok(await p.evaluate(t=>state.text.endsWith(t),tail.slice(0,left)+tail.slice(right)));
      await k.press('Meta+z');
      await p.waitForFunction(t=>!dirty&&state.text.endsWith(t),tail);
    }
  }
});
console.log('A late Markdown index restores both sides of a real range without replacing the field, selection or early edits');
