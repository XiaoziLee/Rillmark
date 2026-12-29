import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// The initial viewport and the prefix index are independent reads. Deliver
// the second one only after a real edit, even on a fast machine.
await test(async(p,k,f,q)=>{
  for(const kind of ['code','table','math']){
    const target={page:4,offset:340};
    const early=await p.evaluate(async({kind,target})=>{
      const text=kind==='table'?'|甲|乙|\r\n|---|---|\n'+'|一|二|\r\n'.repeat(44000):
        kind==='math'?'$$\n'+'x+y+\n'.repeat(96000)+'x\n$$\r\n':
          '~~~rust\n'+'let x=1;\r\n'.repeat(48000)+'~~~\r\n';
      await webOpen(new File(['\ufeff# 开始\r\n\r\n',text,'\n# 后文\n\n','正文\n\n'.repeat(300000)],kind+'.md'));
      const store=flow.store,fetch=store.fetch;
      const wait=new Promise(resolve=>{window.deliver=resolve});
      store.fetch=async(...args)=>{
        if(args[0]===0)await wait;
        return fetch(...args);
      };
      await flow.jump(target);
      window.hostField=active.field;
      window.before=state.text;
      return [active.block.kind,flow.cursor(),flow.cursor(true)];
    },{kind,target});
    assert.deepEqual(early,['context-pending',target,target]);
    await k.insertText('新🌙');
    const snapshot=await p.evaluate(()=>{
      const f=active.field,to=f.selectionStart;
      f.setSelectionRange(to-3,to,'backward');
      const s={from:flow.cursor(),to:flow.cursor(true),patch:[...pageEdits],text:state.text,y:caretY(f)};
      deliver();return s;
    });
    await p.waitForFunction(()=>flow.cachedContext(3)&&!paper.hasAttribute('data-context-pending'));
    const after=await p.evaluate(()=>{
      const f=active.field;
      return [paper.hasAttribute('data-context-pending'),active.block.kind,
        f===hostField,document.activeElement===f,f.value.slice(...selection()),f.selectionDirection];
    });
    assert.deepEqual(after,[false,kind==='table'?'table-fragment':kind,true,true,'新🌙','backward'],kind);
    assert.deepEqual(await p.evaluate(()=>[flow.cursor(),flow.cursor(true),[...pageEdits],state.text]),
      [snapshot.from,snapshot.to,snapshot.patch,snapshot.text]);
    assert.ok(Math.abs(await p.evaluate(()=>caretY(active.field))-snapshot.y)<3,kind);
    await k.press('Backspace');
    assert.ok(await p.evaluate(()=>state.text===before));
    await k.press('Control+z');
    await p.waitForFunction(()=>!flow.reading&&state.text.includes('新🌙'));
    assert.deepEqual(await p.evaluate(()=>[flow.cursor(),flow.cursor(true),state.text]),
      [snapshot.from,snapshot.to,snapshot.text]);
    await k.press('Control+z');
    await p.waitForFunction(()=>!flow.reading&&!dirty&&!pageEdits.size);
    assert.deepEqual(await p.evaluate(()=>[flow.cursor(),state.text===before]),[target,true]);
  }
});
