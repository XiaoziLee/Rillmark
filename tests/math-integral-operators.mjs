import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const terms=['intop','ointop'].flatMap((op,i)=>[
  ['$$','',true],['$','',false],['$$','\\nolimits',false],['$','\\limits',true]
].map(([delimiter,style,vertical])=>({
  source:delimiter+'\\'+op+style+'_{0}^{1} x\\,dx'+delimiter,
  sign:i?'∮':'∫',vertical
})));
const text=terms.map(({source})=>source).join('\n\n');
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>{state.inline=true;loadFile({name:'积分.md',text})},text);
  async function measure(target){
    const rows=await target.locator('math').evaluateAll(async ms=>{
      const b=e=>e.getBoundingClientRect();
      b(ms[0]);await document.fonts.ready;
      return ms.map(m=>{
        const op=m.querySelector('mo'),[low,high]=m.querySelectorAll('mn');
        const center=e=>b(e).top+b(e).height/2;
        return {
          sign:op.textContent,
          top:center(op)-center(high),bottom:center(low)-center(op),
          side:(b(low).left+b(high).left+Math.min(b(low).width,b(high).width))/2-b(op).left,
          vertical:center(high)<b(op).top&&center(low)>b(op).bottom
        };
      });
    });
    assert.equal(rows.length,terms.length);
    rows.forEach((r,i)=>{
      const reason=JSON.stringify([terms[i],r]);
      assert.equal(r.sign,terms[i].sign,reason);
      assert.ok(r.top>0&&r.bottom>0,reason);
      assert.equal(r.vertical,terms[i].vertical,reason);
    });
  }
  await measure(q('#paper'));
  const saved=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const copy=await p.context().browser().newPage();
  try{await copy.setContent(await readFile(await (await saved).path(),'utf8'));await measure(copy)}
  finally{await copy.close()}
  assert.deepEqual(await p.evaluate(()=>[state.text,dirty]),[text,false]);
  for(const [prefix,name,arg] of [['into','intop','a'],['ointo','ointop','C']]){
    await p.evaluate(()=>{loadFile({name:'积分.md',text:'$$\n\n$$'});draw(3)});
    await k.type('\\'+prefix);
    assert.ok((await q('.math-completions [aria-selected=true]').textContent()).startsWith('\\'+name));
    await k.press('Tab');
    assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),arg);
    await k.press('Control+z');
    assert.equal(await f.inputValue(),'$$\n\\'+prefix+'\n$$');
  }
});
console.log('Integral operators honor display style, explicit overrides, completion and offline export');
