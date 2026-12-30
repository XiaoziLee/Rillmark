import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from '../browser.mjs';
import {writeSample} from '../helpers/sample-png.mjs';

const text=await readFile('docs/mac-0.33.36/River-day.md','utf8');
const times=Array.from(text.matchAll(/^1\. \*\*(\d\d):(\d\d)\*\* · /gm),m=>60*Number(m[1])+Number(m[2]));
assert.deepEqual(times,Array.from({length:144},(_,i)=>i*10));
for(const width of [780,392])await test(async(p,k,f,q)=>{
  const network=[];
  await p.route(/^https?:/,route=>{network.push(route.request().url());return route.abort()});
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  for(const theme of ['light','dark']){
    await p.emulateMedia({colorScheme:theme,reducedMotion:'reduce'});
    await p.evaluate(async({text,theme})=>{
      rillNative({type:'opened',documentId:theme==='light'?770:771,name:'River-day.md',text});
      await document.fonts.ready;
      paper.querySelectorAll('li')[64].scrollIntoView({block:'center'});
    },{text,theme});
    const rows=q('#paper ol li'),row=rows.nth(64);
    assert.equal(await rows.count(),144);
    const point=await row.evaluate(li=>{
      const node=li.lastChild,start=node.data.indexOf('cormorant');
      const range=new Range();range.setStart(node,start);range.setEnd(node,start+9);
      const r=range.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2];
    });
    await p.mouse.click(...point);await k.press('Meta+d');
    const selected=()=>f.evaluate(e=>e.value.slice(e.selectionStart,e.selectionEnd));
    assert.equal(await selected(),'cormorant');
    assert.equal(await row.evaluate(li=>li.parentElement.start+Array.from(li.parentElement.children).indexOf(li)),65);
    assert.equal(await row.locator('strong').textContent(),'10:40');
    await p.mouse.move(width-4,744);
    const first=await rows.nth(60).boundingBox(),last=await rows.nth(68).boundingBox();
    const x=width<500?0:Math.max(0,Math.floor(first.x)-56),y=Math.floor(first.y)-2;
    const end=Math.ceil(last.y+last.height)+2;
    assert.ok(y>60&&end<730);
    const file='shot-log-'+theme+(width<500?'-narrow':'')+'.png';
    const clip={x,y,width:Math.min(width-x,420),height:end-y};
    await writeSample(file,await p.screenshot({animations:'disabled',clip}));
    console.log(file,clip.width,clip.height);
    await k.insertText('heron');
    assert.equal(await p.evaluate(()=>serialized()),text.replace('cormorant','heron'));
    assert.equal(await rows.count(),144);
    await k.press('Meta+z');
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
    await k.press('Meta+/');assert.equal(await f.inputValue(),text);
    await k.press('Meta+/');await k.press('Escape');
  }
  assert.deepEqual(network,[]);
},{width,height:820,deviceScaleFactor:2});
console.log('The shot log keeps 144 labels and repeated Markdown markers across a word edit and undo');
