import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,a,b=a)=>p.evaluate(({text,a,b})=>{
    loadFile({name:'试写.md',text});draw(a,b);
  },{text,a,b});
  const menu=command=>p.evaluate(command=>rillNative({type:'menu',command}),command);
  const source=()=>p.evaluate(()=>state.text);
  const range=()=>f.evaluate(t=>[t.value.slice(t.selectionStart,t.selectionEnd),t.selectionDirection]);
  const scale=()=>q('#paper').evaluate(el=>el.style.getPropertyValue('--document-scale'));
  const title='### 看见🌊和山';
  for(const [up,down] of [[()=>k.press('Meta+='),()=>k.press('Meta+-')],[()=>menu('promote'),()=>menu('demote')]]){
    await open(title,6,9);await f.evaluate(t=>t.setSelectionRange(6,9,'backward'));
    await up();
    assert.equal(await source(),'## 看见🌊和山');
    assert.deepEqual(await range(),['🌊和','backward']);
    assert.equal(await q('.mac-structured h2').textContent(),'看见🌊和山');
    await k.press('Meta+z');assert.equal(await source(),title);
    assert.deepEqual(await range(),['🌊和','backward']);
    await k.press('Meta+Shift+z');assert.deepEqual(await range(),['🌊和','backward']);
    await down();assert.equal(await source(),title);assert.equal(await scale(),'1');
  }
  await open('新标题',1,3);await f.evaluate(t=>t.setSelectionRange(1,3,'backward'));
  await k.press('Meta+3');assert.equal(await source(),'### 新标题');
  await k.press('Meta+0');assert.equal(await source(),'新标题');
  await k.press('Meta+z');assert.deepEqual(await range(),['标题','backward']);
  await k.press('Meta+z');assert.deepEqual(await range(),['标题','backward']);
  for(const [text,keys] of [['正文','='],['# 最大','='],['###### 最小','-'],['#标签','-']]){
    await open(text,text.length);await k.press('Meta+'+keys);
    assert.equal(await source(),text);assert.equal(await p.evaluate(()=>dirty),false);
    assert.equal(await scale(),'1');
  }
  await open(title,6);await f.dispatchEvent('compositionstart');await k.press('Meta+=');
  await menu('demote');await f.dispatchEvent('compositionend');assert.equal(await source(),title);
  await k.press('Meta+Shift+=');assert.equal(await scale(),'1.1');
  await k.press('Meta+Shift+-');assert.equal(await scale(),'1');
  await menu('mac-zoom-out');assert.equal(await scale(),'0.9');
  await k.press('Meta+Shift+0');assert.equal(await scale(),'1');assert.equal(await source(),title);
  for(const literal of ['```md\n### 文字\n```','$$\n### 文字\n$$','---\n### 文字\n---']){
    await open(literal,literal.indexOf('文字'));await k.press('Meta+=');
    assert.equal(await source(),literal);
  }
  const mixed='# 日出\n\n### 海岸\n\n正文\n\n###### 日落';
  await open(mixed,0);await k.press('Meta+/');await f.selectText();await k.press('Meta+=');
  assert.equal(await source(),'# 日出\n\n## 海岸\n\n正文\n\n##### 日落');
  await k.press('Meta+z');assert.equal(await source(),mixed);
  await p.evaluate(()=>{state.readOnly=true});await k.press('Meta+-');assert.equal(await source(),mixed);
});
