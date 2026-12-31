import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {quoteDocument} from './helpers/mac-quote-document.mjs';
import {startPreedit} from './helpers/preedit.mjs';

await test(async(p,k,f,q)=>{
  const open=await quoteDocument(p,q),ime=await startPreedit(p);
  for(const mode of ['ordinary','dense','disk'])for(const title of [false,true]){
    const lead=(title?'### ':'')+'Opening',a=lead.length,b=a+4;
    const rest='South bank\r\n\r\nEnd';
    const text='\ufeff'+lead+'\r\n\r\n> North **bank**\n> *moss*\r\n>\n> '+rest;
    const want='\ufeff'+lead+'河边North **bank**\n*moss*\r\n\n> '+rest;
    const check=await open(text,title?b:a,mode);
    await k.press(title?'Shift+ArrowLeft':'Shift+ArrowRight');
    const selected=()=>check(text,a,b,title?'backward':'forward');
    await selected();
    const original=await q('.inline-sheet').first().elementHandle();
    await ime.compose('he');
    assert.equal(await q('.mac-marked-text').textContent(),'he');
    await ime.compose('');await selected();
    assert.ok(await original.evaluate(s=>s===active.node.querySelector('.inline-sheet')));
    const sample=()=>p.evaluate(()=>['strong','em','blockquote'].map(selector=>{
      const el=paper.querySelector(selector);
      return [el.textContent.trim(),el.getBoundingClientRect().top];
    }));
    let before;
    for(const spelling of ['h','he','hebian']){
      await ime.compose(spelling);
      assert.equal(await q('.inline-sheet .mac-marked-text').textContent(),spelling);
      assert.equal(await q('.inline-sheet .mac-quote-line').count(),1);
      assert.equal(await q('.inline-sheet .inline-mark').count(),0);
      assert.equal(await q('.inline-sheet strong').textContent(),'bank');
      assert.equal(await q('.inline-sheet em').textContent(),'moss');
      assert.ok(await p.evaluate(()=>!dirty&&!pageEdits.size&&composing&&active.field===document.activeElement));
      const current=await sample();
      before??=current;
      assert.deepEqual(current,before);
      assert.ok(current[1][1]>current[0][1]+15&&current[2][1]>current[1][1]+15);
    }
    await ime.commit('河边');await check(want,a+2);
    const after=await sample();
    assert.deepEqual(after.map(r=>r[0]),before.map(r=>r[0]));
    for(let i=0;i<3;i++)assert.ok(Math.abs(after[i][1]-before[i][1])<=2,JSON.stringify({mode,title,before,after}));
    await k.press('Meta+z');await selected();
  }
},{width:830,height:760});
console.log('Mac composition across a quote preserves soft lines, italics, the next quotation, cancellation and a single undo');
