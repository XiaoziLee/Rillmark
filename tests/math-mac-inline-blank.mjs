import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(line,at)=>p.evaluate(([line,at])=>{
    loadFile({name:'Shore.md',text:'\ufeff'+line.replaceAll('\n','\r\n')+'\r\n\r\nAfter.\n'});
    if(at!=null)draw(at);
    const box=paper.querySelector('.mac-math-strip').getBoundingClientRect();
    const x=paper.getBoundingClientRect().right-90;
    if(x<box.right+8)throw Error('Expected space beside the equation');
    return [x,box.top+box.height/2];
  },[line,at]);
  const range=()=>f.evaluate(el=>[active.start+el.selectionStart,active.start+el.selectionEnd,
    el===document.activeElement,!!active.inlineEquation]);
  for(const line of ['result $x$。','result $x$','result \\(x\\)）！','**Alpha $x$**','**$x$**',
    '> result $x$。','- first $x$。\n- second $x$。','### result $x$。','result $x$  \nnext',
    '[$x$](lake.md)','$x$。$x$！','result **$x$**。','result **$x$。**']){
    const at=line.split('\n')[0].trimEnd().length;
    const before='\ufeff'+line.replaceAll('\n','\r\n')+'\r\n\r\nAfter.\n';
    const after=before.slice(0,1+at)+'改🌊'+before.slice(1+at);
    for(const start of line.includes('\n')?[null]:[null,Math.max(0,line.indexOf('result')+1)]){
      const pos=await open(line,start);
      await p.mouse.click(...pos);
      assert.deepEqual(await range(),[at,at,true,false],line+' at '+start);
      await k.insertText('改🌊');
      assert.equal(await p.evaluate(()=>serialized()),after);
      await k.press('Meta+z');
      assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[before,false]);
      await k.press('Meta+Shift+z');
      assert.equal(await p.evaluate(()=>serialized()),after);
    }
  }
  const line='🌊 end $x$ and $x$。';
  const pos=await open(line,3);
  await k.down('Shift');await p.mouse.click(...pos);await k.up('Shift');
  assert.deepEqual(await range(),[3,line.length,true,false]);
  await k.insertText('海');await k.press('Meta+s');
  assert.equal(await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1).text),'\ufeff🌊 海\r\n\r\nAfter.\n');
  await open(line);
  await q('#paper math').last().click();
  assert.deepEqual((await range()).slice(0,3),[line.lastIndexOf('x'),line.lastIndexOf('x')+1,true]);
  await open(line);
  await q('#paper math mi').last().evaluate(el=>el.textContent='z');
  await p.mouse.click(...pos);
  assert.deepEqual(await p.evaluate(()=>[!!active,dirty,serialized()]),[false,false,'\ufeff'+line+'\r\n\r\nAfter.\n']);
});
console.log('Mac clicks beside math respect the visible row, punctuation and hidden markup through edits, selection, undo and save');
