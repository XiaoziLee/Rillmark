import {test} from './browser.mjs';
import assert from 'node:assert/strict';

const intro='前向 $\\eqref{eq:one}$\n\n';
const target='$$\nx^2=1\\label{eq:one}\n$$\n\n';
const wrong='~~~tex\n$$x\\label{eq:one}$$\n~~~\n\n';
const reference='#paper a[data-equation="#rm-eq-eq:one"]';
const reached=()=>document.activeElement?.classList.contains('block')&&
  document.activeElement.querySelector('[id="rm-eq-eq:one"]')!==null;
const returned=()=>document.activeElement?.getAttribute('data-equation')==='#rm-eq-eq:one';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(15000);
  for(const [i,pad] of ['正文\n\n'.repeat(40),'段落\n\n'.repeat(3800)].entries()){
    const text=intro+wrong+pad+target+'结束';
    await p.evaluate(text=>{
      state.inline=true;equationTags='all';loadFile({name:'引用.md',text});
    },text);
    await q(reference+'[role=link]').waitFor();
    assert.equal(await p.evaluate(()=>state.dense),i===1);
    assert.equal(await q(reference).getAttribute('href'),null);
    await q(reference).focus();await k.press('Enter');
    await p.waitForFunction(reached);
    assert.ok(await p.evaluate(()=>scrollPane.scrollTop>0));
    await k.press('Alt+ArrowLeft');await p.waitForFunction(returned);
    assert.equal(await q('#heading-return').isVisible(),false);
    await q(reference).click();await p.waitForFunction(reached);
    await q('#heading-return').click();await p.waitForFunction(returned);
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  }
});

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(25000);
  const first='See $\\eqref{eq:one}$\r\n\r\n',after='See $\\eqref{first}$\r\n\r\n';
  const page=(prefix='',suffix='')=>{
    const size=65536-prefix.length-suffix.length;
    const pad='Reading text '.repeat(25)+'\r\n\r\n';
    const mid=pad.repeat(Math.floor((size-4)/pad.length));
    return prefix+mid+'x'.repeat(size-mid.length-4)+'\r\n\r\n'+suffix;
  };
  const pages=[page(first+'$$z\\label{first}$$\r\n\r\n'),
    ...Array(5).fill(page()),page('','$$\r\nx^2\\lab'),
    page('el{eq:one}\r\n$$\r\n\r\n'+after),...Array(29).fill(page())];
  await p.evaluate(async pages=>{
    state.inline=true;equationTags='all';
    await webPage(new File(pages,'links.md'),0,true);
  },pages);
  await q(reference+'[role=link]').waitFor();
  assert.equal(await q(reference).textContent(),'(2)');
  await q(reference).click();await p.waitForFunction(reached);
  const back=q('#paper a[data-equation="#rm-eq-first"][role=link]');
  await back.click();
  await p.waitForFunction(()=>!!document.activeElement.querySelector('[id="rm-eq-first"]')&&
    document.activeElement.classList.contains('block'));
  await k.press('Alt+ArrowLeft');
  await p.waitForFunction(()=>document.activeElement.getAttribute('data-equation')==='#rm-eq-first');
  await k.press('Alt+ArrowLeft');await p.waitForFunction(returned);
  assert.deepEqual(await p.evaluate(()=>[state.large,dirty,pageEdits.size]),[true,false,0]);
});
console.log('Follow and return from equation links by mouse or keyboard, across dense runs and CRLF seams');
