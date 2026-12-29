import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k)=>{
  await p.evaluate(async()=>{
    const prefix='\ufeff保留 H~2~O\r\n\r\n左';
    const text='茶🍃'+'a'.repeat(65536)+'乙';
    const tail='右\n\n'+'后'.repeat(730000);
    const full=m=>prefix+m+text+m+'\r\r'+m+'丙'+m+tail;
    await webOpen(new File([full('')],'跨段删除线.md'));
    const rows=await flow.store.fetch(0,2);
    const offset=(i,x)=>pagePlain(rows[i].text,i).indexOf(x);
    window.matchStrike=async(m,blob=patchedWebDocument(browserFile,sortedPatches()))=>{
      const actual=new TextDecoder('utf-8',{ignoreBOM:true}).decode(await blob.arrayBuffer());
      const item=streamSelection.current;
      return [actual===full(m),item.data.text===text+m+'\n\n'+m+'丙',item.span.direction,dirty];
    };
    downloadMarkdown=blob=>window.savedStrike=blob;
    streamSelection.select({page:1,offset:offset(1,'丙右')+1},{page:0,offset:offset(0,'茶🍃')});
  });
  async function verify(mark){
    await p.waitForFunction(()=>!!streamSelection.current?.data&&!streamSelection.current.formatting&&!flow.reading);
    assert.deepEqual(await p.evaluate(m=>matchStrike(m),mark),[true,true,'backward',!!mark]);
  }
  await verify('');
  await k.press('Control+Shift+x');await verify('~~');
  await k.press('Control+s');
  assert.deepEqual(await p.evaluate(()=>matchStrike('~~',savedStrike)),[true,true,'backward',true]);
  await k.press('Control+z');await verify('');
  await k.press('Control+y');await verify('~~');
  await p.evaluate(()=>executeEditorCommand('strike'));await verify('');
  await p.evaluate(()=>document.activeElement.dispatchEvent(
    new InputEvent('beforeinput',{inputType:'formatStrikeThrough',bubbles:true,cancelable:true})));
  await verify('~~');
  await k.press('Control+z');await verify('');
});
console.log('Cross-page strikethrough retains source bytes, original subscripts and backward selection');
