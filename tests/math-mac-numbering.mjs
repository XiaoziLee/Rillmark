import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  const text='$$\nE=mc^2\\tag{能量}\n$$\n\n$$\nx=1\\label{e}\n$$\n\n见 $\\eqref{e}$\n\n$$\ny=2\n$$';
  const tags=()=>q('#paper math[display=block] > mtable > mtr > mtd:last-child mtext').allTextContents();
  const reload=async()=>{
    await p.reload();await q('body[data-ready]').waitFor();
    await p.evaluate(text=>loadFile({name:'能量.md',text}),text);
  };
  await reload();
  assert.equal(await q('#equation-tags').inputValue(),'all');
  assert.deepEqual(await tags(),['(能量)','(1)','(2)']);
  assert.equal(await q('#paper [data-equation]').textContent(),'(1)');
  await q('math[display=block]').last().click();await k.insertText('+z');
  assert.deepEqual(await tags(),['(能量)','(1)','(2)']);
  await k.press('Meta+z');await k.press('Escape');
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty,localStorage.getItem('rillmark.math.v1')]),[text,false,null]);
  for(const mode of ['none','ams']){
    await p.evaluate(tags=>localStorage.setItem('rillmark.math.v1',JSON.stringify({inline:false,tags})),mode);
    await reload();
    assert.deepEqual(await p.evaluate(()=>[state.inline,equationTags,serialized(),dirty]),[false,mode,text,false]);
    assert.deepEqual(await tags(),['(能量)']);
  }
});
console.log('Mac equation numbers reserve manual tags, resolve references and respect both saved numbering opt-outs');
