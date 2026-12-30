import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.ipc={postMessage(){}};window.__rillMac=true});
  await p.reload();await q('body[data-ready]').waitFor();
  const line=' '.repeat(88)+'const long = "🌟";'+' '.repeat(80);
  const fence='~~~javascript\n'+line+'\n\tconst mid = "🌊";\n\nconst end = 12;\n~~~';
  const text='\ufeff'+fence.replaceAll('\n','\r\n')+'\n\n'+fence+'\r';
  const open=async id=>p.evaluate(([documentId,text])=>
    rillNative({type:'opened',documentId,name:documentId+'.md',text}),[id,text]);
  await open(51);
  const first=q('.code pre').first(),other=q('.code pre').last();
  const token=first.locator('.syntax-keyword').first();
  const pos=()=>f.evaluate(e=>e.selectionStart);
  const at=async(x,y,edit)=>{
    await p.waitForFunction(([x,y,edit])=>{
      const [a,b]=paper.querySelectorAll('.code pre');
      return a?.scrollLeft===x&&b?.scrollLeft===y&&(edit?active?.field?.scrollLeft===x:!active);
    },[x,y,edit],{timeout:3000});
  };
  await q('.fence-lines').first().click();
  await other.evaluate(e=>e.scrollLeft=250);
  await first.evaluate(e=>e.scrollLeft=650);
  const left=(await token.boundingBox()).x;
  await token.click();
  const offset=await pos();
  assert.ok(offset>fence.indexOf('const')&&offset<fence.indexOf('const')+5);
  await at(650,250,true);
  assert.ok(Math.abs((await token.boundingBox()).x-left)<1);
  await k.insertText('改');
  await at(650,250,true);
  const insertion=text.indexOf('const')+offset-fence.indexOf('const');
  assert.equal(await p.evaluate(()=>serialized()),text.slice(0,insertion)+'改'+text.slice(insertion));
  await k.press('Meta+z');await at(650,250,true);
  assert.ok(Math.abs((await token.boundingBox()).x-left)<1);
  await k.press('Meta+Shift+z');await at(650,250,true);
  await k.press('Meta+z');await at(650,250,true);
  await k.press('Escape');await at(650,250,false);
  await token.click();await at(650,250,true);
  await k.press('ArrowDown');
  await p.waitForFunction(()=>active.field.scrollLeft<160);
  await p.waitForFunction(()=>active.field.scrollLeft===paper.querySelector('.mac-code-layer').scrollLeft);
  assert.ok(await pos()>fence.indexOf('mid'));
  await k.press('Escape');
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  await open(52);await at(0,0,false);
  await first.evaluate(e=>e.scrollLeft=680);await token.click();
  await q('.fence-settings').first().click();await q('#code-wrap').selectOption('wrap');
  await q('#code-options button[type=submit]').click();await q('#code-options').waitFor({state:'detached'});
  await at(0,0,true);
  await k.press('Escape');await at(0,0,false);
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
},{width:500,height:760});
console.log('Mac code panes stay horizontally anchored through click, input, history, exit and file changes');
