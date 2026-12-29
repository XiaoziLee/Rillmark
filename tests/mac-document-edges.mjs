import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {coldEdge} from './helpers/mac-cold-edge.mjs';

await test(async(p,k,f,q)=>{
  const open=await coldEdge(p,q);
  const math='$$\nT = 2\\pi\\sqrt{L/g}\n$$',code='~~~rust\nlet n = 2;\n~~~';
  const fixture='### 月光\n\n> 河岸\n\n';
  const expect=async(source,caret)=>{
    assert.deepEqual(await p.evaluate(()=>{
      const f=active?.field;
      return [f===document.activeElement,f?.value,f?.selectionStart,f?.selectionEnd,
        active?.start+f?.selectionStart===state.caret,!!f&&caretY(f)>scrollPane.getBoundingClientRect().top&&
        caretY(f)<scrollPane.getBoundingClientRect().bottom];
    }),[true,source,caret,caret,true,true]);
  };
  for(const [i,block] of [code,math,'\\[\nx^2\n\\]','$$x=1$$'].entries()){
    const at=block.includes('\n')?block.lastIndexOf('\n'):block.length-2;
    const text=fixture+block;
    await open(text,i);
    await k.press('Meta+ArrowDown');
    await p.waitForFunction(()=>indexReply&&!flow.reading&&!!active?.field);
    await p.evaluate(()=>{window.originalField=active.field;indexReply()});
    await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending'));
    assert.ok(await p.evaluate(()=>active.field===window.originalField&&!dirty));
    await expect(block,at);
    const char=i?'+3':'光';
    await k.insertText(char);
    assert.equal(await p.evaluate(()=>pageEdits.get(39).text),fixture+block.slice(0,at)+char+block.slice(at));
    await k.press('Meta+z');await p.waitForFunction(()=>!dirty&&!flow.reading);
    await expect(block,at);
    await k.press('Meta+End');await expect(block,at);
    await k.press('Meta+Home');
    await p.waitForFunction(()=>!flow.reading);
    await expect('Start.',0);
    await k.press('Meta+End');await p.waitForFunction(()=>!flow.reading);
    await expect(block,at);
    // Opening the source must not use the visible-body offset.
    await k.press('Meta+/');await k.press('Meta+End');
    assert.ok(await p.evaluate(()=>state.raw&&active.start+active.field.selectionStart===state.text.length));
  }
  for(const [i,first] of ['### 月光','> 引用','- [ ] 散步',math,code].entries()){
    const block=i%2?math:code;
    const firstAt=[4,2,6,3,8][i];
    for(const dense of [false,true]){
      const text=first+'\n\n'+'正文。\n\n'.repeat(dense?4100:2)+block;
      await p.evaluate(text=>rillNative({type:'opened',name:'短文.md',documentId:81,text}),text);
      await k.press('Meta+ArrowUp');await expect(first,firstAt);
      await k.press('Meta+End');await expect(block,block.lastIndexOf('\n'));
      await k.press('Meta+Home');await expect(first,firstAt);
      await k.insertText('新');
      assert.equal(await p.evaluate(()=>serialized()),text.slice(0,firstAt)+'新'+text.slice(firstAt));
      await k.press('Meta+z');
      assert.equal(await p.evaluate(()=>serialized()),text);
      await k.press('Meta+ArrowDown');await expect(block,block.lastIndexOf('\n'));
    }
  }
  // Delayed index validation has no right to relocate a chosen source
  // position. A literal source selection can include the closing line.
  await open(fixture+code,15);
  await k.press('Meta+End');await p.waitForFunction(()=>indexReply&&!flow.reading);
  await f.evaluate(el=>el.setSelectionRange(el.value.length-2,el.value.length,'backward'));
  await p.evaluate(()=>indexReply());
  await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending'));
  assert.deepEqual(await f.evaluate(el=>[el.value.slice(el.selectionStart,el.selectionEnd),el.selectionDirection]),['~~','backward']);
  assert.ok(await p.evaluate(()=>!dirty));
},{width:810,height:530});
console.log('Mac document navigation targets visible writing positions while source selections retain absolute offsets');
