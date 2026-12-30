import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=text=>p.evaluate(async text=>{
    loadFile({name:'Tide.md',text});await document.fonts.ready;
  },text);
  const rows=Array.from({length:190},(_,i)=>'> 🌊 Tide '+i+' **echo** and *water*');
  for(const separator of ['\n>\n','\n','\n> \n']){
    const text='Start\n\n'+rows.join(separator)+'\n\nFinish';
    await open(text);
    const geometry=()=>p.evaluate(()=>{
      const quotes=Array.from(paper.querySelectorAll('blockquote'),b=>b.getBoundingClientRect());
      return [Array.from(paper.querySelectorAll('blockquote em'),e=>e.getBoundingClientRect().top),
        quotes.slice(1).map((r,i)=>r.top-quotes[i].bottom)];
    });
    const [tops,gaps]=await geometry();
    assert.equal(tops.length,rows.length);
    const first=await q('#paper .quote').first().locator('strong').count();
    assert.ok(first>1&&first<128,'bound the work per click');
    assert.ok(gaps.every(v=>Math.abs(v)<1),'continuous rule');
    for(let i=1;i<tops.length;i++)assert.ok(Math.abs(tops[i]-tops[i-1]-tops[1]+tops[0])<1,'line spacing at '+i);
    for(const i of [0,first,115,rows.length-1]){
      const word=q('#paper blockquote strong').nth(i);
      await word.scrollIntoViewIfNeeded();
      const box=await word.boundingBox();
      await p.mouse.click(box.x+1,box.y+box.height/2);
      const at=text.indexOf(rows[i])+rows[i].indexOf('echo');
      assert.equal(await p.evaluate(()=>active.start+active.field.selectionStart),at);
      assert.ok(await q('.mac-structured .mac-quote-line').count()>1);
      const [live,edges]=await geometry();
      assert.ok(edges.every(v=>Math.abs(v)<1),'continuous while writing');
      assert.equal(live.length,rows.length);
      assert.ok(Math.abs(live[i]-box.y)<5,'no jump on focus');
      await k.insertText('溪');
      assert.equal(await p.evaluate(()=>serialized()),text.slice(0,at)+'溪'+text.slice(at));
      await k.press('Meta+z');assert.equal(await p.evaluate(()=>serialized()),text);
      await k.press('Escape');
    }
  }
  // A nested quote and emphasis spanning multiple lines must retain their structure.
  for(const extra of ['> > Nested','> *continued\n> here*']){
    const text=rows.slice(0,100).join('\n')+'\n'+extra+'\n'+rows.slice(100).join('\n');
    await open(text);
    assert.equal(await q('#paper blockquote blockquote').count(),extra.includes('Nested')?1:0);
    assert.equal(await q('#paper em br').count(),extra.includes('continued')?1:0);
    assert.equal(await p.evaluate(()=>serialized()),text);
  }
},{width:800,height:740});
console.log('Long Mac quotes keep soft lines, paragraph gaps, emphasis, clicks and exact source offsets');
