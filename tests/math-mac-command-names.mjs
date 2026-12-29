import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  for(const [left,right] of [['总计 \\(x+','\\)。'],['$$\nx+','\n$$']]){
    for(const [word,first] of [['sum','i=1'],['int','a'],['lim','x']]){
      // The full word \\in is already a valid membership operator.
      const prefix='\\'+word.slice(0,word==='int'?1:2);
      const open=()=>p.evaluate(({text,pos})=>{
        loadFile({name:'算子.md',text});draw(pos);
      },{text:left+right,pos:left.length});
      await open();await k.type(prefix);
      const item=q('.math-option').filter({hasText:new RegExp('^\\\\'+word+'(?![A-Za-z])')}).first();
      assert.equal(await item.evaluate(el=>el.firstChild.data),'\\'+word);
      await item.click();
      assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),first);
      assert.ok((await f.inputValue()).startsWith(left+'\\'+word+'_{'));
      await k.press('Meta+z');
      assert.equal(await p.evaluate(()=>serialized()),left+prefix+right);
      await open();await k.type('\\'+word);
      assert.equal(await q('.math-completions').count(),0);
      await k.type('_1');
      assert.equal(await p.evaluate(()=>serialized()),left+'\\'+word+'_1'+right);
    }
  }
});
console.log('Mac TeX operators keep subscripts out of command names and accept either a complete word or a snippet');
