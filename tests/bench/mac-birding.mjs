// Exercise the complete note shipped beside the Mac app, using pointer and key input.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from '../browser.mjs';

const name='溪边观鸟.md',text=readFileSync('docs/'+name,'utf8');
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(({name,text})=>rillNative({type:'opened',documentId:1,name,text}),{name,text});
  const check=async expected=>assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[expected,expected!==text]);
  const shot=async id=>{
    await p.mouse.move(5,362);
    await p.evaluate(async()=>{await document.fonts.ready;for(let i=0;i<4;i++)await new Promise(requestAnimationFrame)});
    assert.equal(await p.evaluate(()=>scrollPane.scrollWidth-scrollPane.clientWidth),0);
    const heading=await q('#paper h1').boundingBox();
    assert.ok(heading.y>=18);
    assert.equal(await p.evaluate(()=>scrollPane.scrollTop),0);
    await p.screenshot({path:'test-results/birding-'+id+'.png',animations:'disabled',caret:'initial'});
  };
  const current=()=>f.evaluate(t=>active.start+t.selectionStart);
  const items=q('#paper blockquote ul li');
  const states=()=>q('#paper blockquote input[type=checkbox]').evaluateAll(boxes=>boxes.map(b=>b.checked));
  assert.deepEqual(await states(),[true,false,false]);
  const title=q('#paper blockquote h3').first();
  const location=async()=>Promise.all([title,items.nth(1),q('#paper blockquote').last()].map(async el=>{
    const {x,y}=await el.boundingBox();return [Math.round(x),Math.round(y)];
  }));
  const initial=await location();
  await items.nth(1).click();await k.press('Meta+ArrowRight');
  assert.equal(await current(),text.indexOf('时间')+2);
  await check(text);
  assert.deepEqual(await location(),initial);
  await shot('before');
  await k.press('Control+x');assert.deepEqual(await states(),[true,true,false]);
  const marked=text.replace('[ ] 记下','[x] 记下');
  await check(marked);
  await k.press('Enter');await k.insertText('辨认鸟鸣的方向');
  const next=marked.replace('时间','时间\n> - [ ] 辨认鸟鸣的方向');
  await check(next);assert.deepEqual(await states(),[true,true,false,false]);
  await k.press('Tab');
  const nested=next.replace('> - [ ] 辨认','>   - [ ] 辨认');
  await check(nested);assert.equal(await current(),nested.indexOf('方向')+2);
  assert.equal(await q('blockquote ul ul').count(),1);
  await shot('after');
  for(const expected of [next,marked.replace('时间','时间\n> - [ ] '),marked,text]){
    await k.press('Meta+z');await check(expected);
  }
  await k.press('Escape');
  await q('#paper blockquote ol li').nth(1).click();await k.press('Meta+ArrowRight');
  assert.equal(await current(),text.indexOf('芦苇荡')+3);
  await k.press('Enter');await k.insertText('河湾');
  await check(text.replace('5. 浅滩','5. 河湾\n> 6. 浅滩'));
  await k.press('Meta+z');await k.press('Meta+z');await check(text);
  await k.press('Escape');await title.click();await k.press('Meta+ArrowLeft');
  assert.equal(await current(),text.indexOf('清晨'));
  await k.press('ArrowRight');await k.press('ArrowRight');await k.press('Enter');
  await check(text.replace('清晨的记录','清晨\n>\n> ### 的记录'));
  await k.press('Meta+z');await check(text);
  console.log('Birding sample: pointer entry, task shortcut, Return, Tab, numbering, heading split and full undo OK');
},{width:592,height:772});
