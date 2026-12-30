import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const tick='\x60',solo=tick.repeat(2)+' '+tick+' '+tick.repeat(2);
  const open=(text,at)=>p.evaluate(({text,at})=>{
    loadFile({name:'Literals.md',text});if(at!=null)draw(at);
  },{text,at});
  const code=q('#paper code'),sheet=q('.inline-sheet');
  for(const prefix of ['', '### ', '> ', '- [ ] ']){
    const line=prefix+':joy: [岸](local.md) '+solo+' 与 '+solo+' 以及 '+tick+'  🌊  '+tick+' $x^2$';
    const doc='\ufeff'+line+'\r\n\r\nAfter.\r\n';
    await open(doc);
    assert.deepEqual(await code.allTextContents(),[tick,tick,' 🌊 ']);
    const bodies=await code.evaluateAll(nodes=>nodes.map(el=>{
      const n=el.firstChild,b=blocks.find(b=>b.node.contains(n));
      return [sourceOffset(b,n,0),sourceOffset(b,n,n.length)];
    }));
    const first=line.indexOf(solo)+3,second=line.lastIndexOf(solo)+3,last=line.indexOf('🌊')-1;
    assert.deepEqual(bodies,[[first,first+1],[second,second+1],[last,last+4]],prefix);
    const xy=await code.nth(1).evaluate(el=>{
      const r=new Range();r.selectNodeContents(el);
      const b=r.getBoundingClientRect();return [b.x+b.width*.1,b.y+b.height*.5];
    });
    await p.mouse.click(...xy);
    assert.equal(await f.evaluate(el=>el.selectionStart),second);
    assert.deepEqual(await sheet.locator('code').allTextContents(),[tick,tick,' 🌊 ']);
    assert.deepEqual(await sheet.locator('.inline-mark').allTextContents(),[tick.repeat(2)+' ',' '+tick.repeat(2)]);
    await k.insertText('甲');
    assert.deepEqual(await sheet.locator('code').allTextContents(),[tick,'甲'+tick,' 🌊 ']);
    assert.equal(await sheet.locator('math').count(),1);
    assert.equal(await sheet.locator('.inline-alias').textContent(),'😂');
    const edit=doc.slice(0,second+1)+'甲'+doc.slice(second+1);
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[edit,true]);
    await k.press('Meta+z');assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[doc,false]);
    await k.press('Meta+Shift+z');await k.press('Meta+s');
    assert.equal(await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1).text),edit);
  }
  for(const body of [' x ',tick+'word'+tick,tick.repeat(2),'   ']){
    const text='测试 '+body+' 完成。';
    await open(text,3);
    await f.evaluate((el,body)=>el.setSelectionRange(3,3+body.length,'backward'),body);
    await k.press('Meta+Shift+Backquote');
    assert.deepEqual(await sheet.locator('code').allTextContents(),[body]);
    assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),body);
    await k.press('Meta+Shift+Backquote');
    assert.equal(await f.inputValue(),text);
  }
});
console.log('Padded code and literal backticks preserve body offsets, formatting selections, history and saved source');
