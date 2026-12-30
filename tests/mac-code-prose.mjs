import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const sheet=q('.inline-sheet'),code=sheet.locator('code');
  const open=(text,at)=>p.evaluate(({text,at})=>{loadFile({name:'Shell.md',text});draw(at)},{text,at});
  for(const [width,body] of [[1,'cargo run'],[2,'a\x60b'],[3,'a\x60\x60b']]){
    const mark='\x60'.repeat(width),line='使用 '+mark+body+mark+' 完成。';
    const text='\ufeff'+line+'\r\n\r\nNext.';
    await open(text,1);
    assert.deepEqual(await code.allTextContents(),[body]);
    assert.equal(await sheet.locator('.inline-mark').count(),0);
    const target=await code.evaluate(el=>{
      const r=new Range();r.setStart(el.firstChild,0);r.setEnd(el.firstChild,1);
      const b=r.getBoundingClientRect();return [b.left+b.width*.15,b.top+b.height*.5];
    });
    await p.mouse.click(...target);
    assert.equal(await f.evaluate(el=>el.selectionStart),line.indexOf(body));
    assert.deepEqual(await sheet.locator('.inline-mark').allTextContents(),[mark,mark]);
    await k.insertText('新');
    assert.equal(await p.evaluate(()=>serialized()),text.replace(body,'新'+body));
    assert.equal(await code.textContent(),'新'+body);
    await k.press('Meta+z');assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
    await k.press('Meta+Shift+z');await k.press('Escape');
    assert.equal(await q('#paper p > code').textContent(),'新'+body);
  }
  await open('前后',1);await k.press('Meta+Shift+Backquote');
  assert.equal(await code.textContent(),'前后');
  await k.insertText('原样');assert.equal(await code.textContent(),'前原样后');
  await k.press('ArrowRight');await k.press('ArrowRight');
  assert.equal(await sheet.textContent(),'前原样后');
  await k.type(' ok');
  assert.equal(await sheet.textContent(),'前原样后 ok');
  assert.equal(await f.inputValue(),'\x60前原样后\x60 ok');
  await open('before ',7);
  await k.type('\x60map\x60');
  assert.deepEqual(await code.allTextContents(),['map']);
  await k.type(' after');
  assert.equal(await sheet.textContent(),'before map after');
  await k.press('Meta+/');
  assert.equal(await f.inputValue(),'before \x60map\x60 after');
  await k.press('Meta+/');
  for(const text of ['before \x60unfinished','TRICK','\x60\x60\x60js\nx\n\x60\x60\x60']){
    await open(text,1);
    assert.equal(await sheet.count(),0);
    if(text==='TRICK')assert.equal(await p.evaluate(()=>!!active.inlineLayout),false);
  }
});
console.log('Single and repeated Mac backtick delimiters stay local without other formatting in the paragraph');
