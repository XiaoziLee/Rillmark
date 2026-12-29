// RILLMARK_MAC_TAIL_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
// Same bytes as the mixed-ending document opened through the Mac file panel.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
export const source='\ufeff'+Array.from({length:4200},(_,i)=>
  '### 河边日记 '+i+'\r\n\r\n> 窗边的光\r\n\r\n山路 '+i+' **sunrise**\r\n\r\n'+'青山依旧。'.repeat(50)+'\r\n\r\n'
).join('')+'尾声🌙\n\r';

export async function macTail(exercise){
  assert.equal(Buffer.byteLength(source),3458595);
  // A real Cmd-End enters the empty paragraph after the two final
  // breaks. Resolve its surrounding headings without a click or blur.
  for(const early of [false,true])await exercise(source,async({p,key,check,disk,history,save,delayRead,open})=>{
    const last=Math.ceil(Buffer.byteLength(source)/65536)-1;
    await delayRead(last-1,()=>key.press('Meta+End'),async()=>{
      await p.waitForFunction(()=>!flow.reading&&paper.hasAttribute('data-context-pending')&&
        active?.field===document.activeElement&&state.text.endsWith('尾声🌙\n\n'));
      assert.equal(await p.evaluate(()=>(window.beforeIndex=active.field).value),'');
      if(early)await key.insertText('新');
    },'readIndex');
    await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending')&&paper.querySelector('.flow-run h3'));
    assert.deepEqual(await p.evaluate(()=>[beforeIndex===active.field,active.field===document.activeElement,
      active.field.selectionStart,active.field.selectionEnd,active.field.value,
      !!paper.querySelector('.flow-run blockquote'),!!paper.querySelector('.flow-run strong')]),
      [true,true,+early,+early,early?'新':'',true,true]);
    if(!early)await key.insertText('新');
    const edited=source+'新';
    await check(source,edited);await key.press('Backspace');await check(source,source);
    await history();await check(source,edited);await save('liveSavePages');await disk(edited);
    await open();await disk(edited);
    console.log('Cold Cmd-End, retained empty editor, no click, typed '+(early?'before':'after')+' Rust index and verified full bytes');
  });
  // Hold a real index response while the initial, unformatted text owns
  // the pointer. After mouseup, type without a second click or focus call.
  await exercise(source,async({p,key,open,check,disk,history,save,delayRead})=>{
    const last=Math.ceil(Buffer.byteLength(source)/65536)-1;
    await delayRead(last-1,()=>p.evaluate(page=>flow.jump({page,offset:Infinity},undefined,false),last),
      async()=>{
        const xy=await p.evaluate(()=>{
          const walker=document.createTreeWalker(paper,NodeFilter.SHOW_TEXT);
          while(walker.nextNode()){
            const node=walker.currentNode,i=node.data.indexOf('尾声🌙');
            if(i<0||!node.parentElement.closest('.context-pending'))continue;
            const r=document.createRange();r.setStart(node,i+1);r.collapse(true);
            const rect=r.getBoundingClientRect();return [rect.left,rect.top+rect.height/2];
          }
        });
        assert.ok(xy,'tail not mounted while waiting for the real Rust index');
        await p.mouse.move(...xy);await p.mouse.down();
      },'readIndex');
    await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending')&&paper.querySelector('.paragraph p'));
    await p.mouse.up();
    assert.deepEqual(await p.evaluate(()=>[active?.field===document.activeElement,
      active?.field?.value,active?.field?.selectionStart,active?.field?.selectionEnd,!!streamSelection.current]),
      [true,'尾声🌙',1,1,false]);
    const modified=source.replace('尾声🌙','尾新声🌙');
    await key.insertText('新');await check(source,modified);
    await key.press('Backspace');await check(source,source);
    await history();await check(source,modified);
    await save('liveSavePages');await disk(modified);await check(modified,modified);
    await open();await disk(modified);
    console.log('Rust index arrived between pointerdown and pointerup, verified edited bytes on reopen');
  });
  await exercise(source,async({p,key,open,check,disk,history,save})=>{
    const field=p.locator('#paper textarea');
    const tail=async body=>{
      await key.press('Meta+End');
      await p.waitForFunction(body=>!flow.reading&&!pageBusy&&state.text.includes(body),body);
      const row=p.locator('#paper p').filter({hasText:body});
      await row.waitFor();
      await row.scrollIntoViewIfNeeded();
      const xy=await row.evaluate(el=>{
        const r=document.createRange();r.selectNodeContents(el);
        const box=r.getBoundingClientRect();return {x:box.left+box.width/2,y:box.top+box.height/2};
      });
      await p.mouse.click(xy.x,xy.y);
      assert.deepEqual(await p.evaluate(()=>[active?.field===document.activeElement,
        active?.field?.value,!!streamSelection.current]),[true,body,false]);
      await key.press('Meta+ArrowRight');
      assert.equal(await field.evaluate(el=>el.selectionStart),body.length);
    };
    const home=async()=>{
      await key.press('Meta+Home');
      await p.waitForFunction(()=>!flow.reading&&!pageBusy&&state.text.startsWith('### 河边日记 0'));
    };
    const edited=source.replace('尾声🌙','尾声🌙新');
    await tail('尾声🌙');await key.insertText('新');await check(source,edited);
    await key.press('Backspace');await check(source,source);
    await history();await check(source,edited);
    await save('liveSavePages');await disk(edited);await check(edited,edited);
    await home();await tail('尾声🌙新');await open();await tail('尾声🌙新');await disk(edited);
    await key.press('Backspace');await check(edited,source);await save('liveSavePages');await disk(source);
    await open();await tail('尾声🌙');await home();await check(source,source);
    console.log('Edited SHA-256',createHash('sha256').update(edited).digest('hex'));
  });
}
