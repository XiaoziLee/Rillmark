import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,pos)=>p.evaluate(({text,pos})=>{
    loadFile({name:'引用里的标题.md',text});if(pos!=null)draw(pos);
  },{text,pos});
  const check=async(text,start,end=start)=>assert.deepEqual(await f.evaluate(el=>[
    serialized(),active.start+el.selectionStart,active.start+el.selectionEnd,document.activeElement===el
  ]),[text,start,end,true]);
  await f.focus();await k.type('> ### ');await k.insertText('观察清单');
  const head=q('#paper blockquote h3');
  assert.equal(await head.count(),1);
  assert.equal(await head.locator('.inline-mark').textContent(),'### ');
  await k.press('Enter');await k.insertText('这是正文');
  const text='> ### 观察清单\n>\n> 这是正文';
  await check(text,text.length);
  assert.equal(await head.textContent(),'观察清单');
  assert.equal(await head.evaluate(el=>parseFloat(getComputedStyle(el).fontSize)>
    parseFloat(getComputedStyle(el.parentNode).fontSize)),true);
  await k.press('Escape');await head.click();await k.press('Meta+ArrowLeft');
  await check(text,6);await k.press('ArrowRight');await k.insertText('新');
  await check(text.replace('观','观新'),8);
  await k.press('Meta+z');await check(text,7);
  for(let n=1;n<=6;n++){
    const prefix=n%2?'> ':'> > ',marker='#'.repeat(n)+' ';
    const start='开头\n\n'+prefix+marker+'甲🌓',tail='乙\n\n收尾';
    const source=start+tail,sep='\n'+prefix.trimEnd()+'\n'+prefix+marker;
    await open(source,start.length);
    await k.press(n%2?'Enter':'Shift+Enter');
    await check(start+sep+tail,start.length+sep.length);
    assert.equal(await q('#paper blockquote h'+n).count(),2);
    await k.press('Meta+z');await check(source,start.length);
    await k.press('Meta+Shift+z');await check(start+sep+tail,start.length+sep.length);
  }
  for(const [source,at,expected,pos] of [
    ['> ### 第一日',6,'### 第一日',4],['> 甲\n>\n> ### 乙',12,'> 甲\n>\n> 乙',8]
  ]){
    await open(source,at);await k.press('Backspace');await check(expected,pos);
    await k.press('Meta+z');await check(source,at);
  }
  await open('> ### 前文\n>\n> 普通',8);
  await k.press('Shift+Enter');await k.insertText('续行');
  await check('> ### 前文\n>\n> 续行\n>\n> 普通',15);
  await k.press('Meta+/');assert.equal(await f.inputValue(),'> ### 前文\n>\n> 续行\n>\n> 普通');
  assert.equal(await head.count(),0);
  for(const source of ['> ### 甲\n> 乙','> 甲\n> ### 乙','> ### 甲\n>\n> ### 乙']){
    await open(source+'\n\n结尾');
    const geometry=async()=>q('#paper blockquote :is(p,.mac-quote-line,h3),#paper > .block:last-child p')
      .evaluateAll(els=>els.map(el=>el.getBoundingClientRect().top));
    const before=await geometry();
    assert.equal(before.length,3);
    await p.evaluate(pos=>draw(pos),source.length);
    assert.deepEqual(await geometry(),before,source);
  }
  for(const plain of ['> ####### 原样','> ###无空格','> 比较 ### 甲','> \\### 示例']){
    await open(plain,plain.length);assert.equal(await head.count(),0);
    await check(plain,plain.length);
  }
});
console.log('Quoted headings format in place, split across quote levels, return to prose and undo at source offsets');
