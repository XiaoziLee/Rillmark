import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {coldEdge} from './helpers/mac-cold-edge.mjs';
await test(async(p,k,f,q)=>{
  const open=await coldEdge(p,q);
  const endings=['\n\r','\n','\r\n','\r\n\r\n','\n\n\n',''];
  for(const [i,ending] of [...endings,'\n','\r\n','\r'].entries()){
    const early=i>=endings.length;
    const tail='### 河边日记 4199\r\n\r\n> 窗边的光\r\n\r\n山路 **sunrise**\r\n\r\n尾声🌙'+ending;
    await open(tail,i);
    await k.press(i%2?'Meta+ArrowDown':'Meta+End');
    await p.waitForFunction(()=>indexReply&&!flow.reading&&paper.hasAttribute('data-context-pending')&&!!active?.field);
    const initial=await p.evaluate(()=>state.text);
    if(early){
      await k.insertText('新🌙');
      await f.evaluate(el=>el.setSelectionRange(1,3,'backward'));
    }
    const before=await p.evaluate(()=>{
      const f=window.originalField=active.field;
      const saved=[f.value,f.selectionStart,f.selectionEnd,state.text,active.block.kind];
      indexReply();
      return saved;
    });
    await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending')||active?.contextChecked);
    const result=await p.evaluate(()=>{
      const f=active.field;
      return [paper.hasAttribute('data-context-pending'),f===originalField,f===document.activeElement,
        f.value,f.selectionStart,f.selectionEnd,state.text,dirty,!!paper.querySelector('h3'),
        !!paper.querySelector('blockquote'),!!paper.querySelector('strong')];
    });
    if(early){
      const head='尾声🌙\n';
      assert.deepEqual(result,[false,true,true,head+'新🌙',head.length+1,head.length+3,
        initial+'新🌙',true,true,true,true]);
      assert.equal(await f.evaluate(el=>el.selectionDirection),'backward');
      await k.press('Delete');
      assert.ok(await p.evaluate(()=>state.text.endsWith('尾声🌙\n新')));
      await k.press('Meta+z');await p.waitForFunction(()=>state.text.endsWith('新🌙'));
    }else{
      assert.deepEqual(result,[false,true,true,...before.slice(0,4),false,true,true,true],JSON.stringify({ending,kind:before[4]}));
      await k.insertText('新');
      assert.ok(await p.evaluate(()=>state.text.endsWith('新')&&dirty));
    }
    await k.press('Meta+z');await p.waitForFunction(()=>!dirty);
    assert.equal(await p.evaluate(()=>state.text),initial);
  }
});
console.log('Mac End settles the last visible headings without a click, including mixed trailing breaks and empty paragraphs');
