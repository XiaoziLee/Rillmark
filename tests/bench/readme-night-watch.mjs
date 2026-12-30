import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from '../browser.mjs';
import {writeSample} from '../helpers/sample-png.mjs';

const text=await readFile('docs/mac-0.33.37/Night-watch.md','utf8');
const times=Array.from(text.matchAll(/^> \*\*(\d\d):(\d\d)\*\* /gm),m=>60*Number(m[1])+Number(m[2]));
assert.deepEqual(times,Array.from({length:72},(_,i)=>(18*60+i*10)%(24*60)));
const at=text.indexOf('\n',text.indexOf('**02:00**'));
for(const width of [780,392])await test(async(p,k,f,q)=>{
  const network=[];
  await p.route(/^https?:/,route=>{network.push(route.request().url());return route.abort()});
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  for(const theme of ['light','dark']){
    await p.emulateMedia({colorScheme:theme,reducedMotion:'reduce'});
    await p.evaluate(async({text,theme})=>{
      rillNative({type:'opened',documentId:theme==='light'?780:781,name:'Night-watch.md',text});
      await document.fonts.ready;
      paper.querySelectorAll('blockquote p')[48].scrollIntoView({block:'center'});
    },{text,theme});
    const entry=q('#paper blockquote p').nth(48);
    const point=await entry.evaluate(row=>{
      const node=row.lastChild,start=node.data.indexOf('faint');
      const range=new Range();range.setStart(node,start);range.setEnd(node,start+5);
      const r=range.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2];
    });
    await p.mouse.click(...point);await k.press('Meta+ArrowRight');
    assert.equal(await p.evaluate(()=>active.start+active.field.selectionStart),at);
    await k.press('Shift+Enter');
    await k.insertText('A second light follows.');
    const next=text.slice(0,at)+'\n> A second light follows.'+text.slice(at);
    assert.equal(await p.evaluate(()=>serialized()),next);
    const rows=q('#paper blockquote strong');
    assert.equal(await rows.count(),72);
    assert.equal(await rows.nth(48).textContent(),'02:00');
    assert.equal(await q('.mac-quote-line .inline-caret').count(),1);
    await p.mouse.move(width-4,795);
    const first=await rows.nth(46).boundingBox(),last=await rows.nth(52).boundingBox();
    const x=width<500?0:Math.max(0,Math.floor(first.x)-44),y=Math.floor(first.y)-12;
    const end=Math.floor(last.y)-10;
    assert.ok(y>60&&end<760);
    const file='night-watch-'+theme+(width<500?'-narrow':'')+'.png';
    const clip={x,y,width:Math.min(width-x,540),height:end-y};
    await writeSample(file,await p.screenshot({animations:'disabled',clip}));
    console.log(file,clip.width,clip.height);
    await k.press('Meta+/');assert.equal(await f.inputValue(),next);
    await k.press('Meta+/');await k.press('Meta+z');await k.press('Meta+z');
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
    await k.press('Escape');
  }
  assert.deepEqual(network,[]);
},{width,height:840,deviceScaleFactor:2});
console.log('The night watch keeps the quote, all 72 timestamps, exact soft break and original Markdown after two undos');
