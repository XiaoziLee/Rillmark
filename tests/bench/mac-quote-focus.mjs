// Run against dist/index.html. With RILLMARK_PREVIEW=1 the test helper
// loads target/preview/index.html. --observe also reports older layouts.
import {test} from '../browser.mjs';
import assert from 'node:assert/strict';

const observe=process.argv.includes('--observe');
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const version=await q('meta[name=application-version]').getAttribute('content');
  await p.evaluate(()=>{
    document.addEventListener('click',()=>{
      const t=window.clicked=performance.now();
      window.focused=null;
      window.painted=new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(performance.now()-t))));
    },true);
    document.addEventListener('focusin',e=>{
      if(e.target===active?.field)window.focused=performance.now()-window.clicked;
    },true);
  });
  for(const count of [190,2048]){
    const rows=Array.from({length:count},(_,i)=>'> Tide 🌙 '+i+' **echo** and *water*');
    const text=rows.join('\n>\n'),samples=[];
    for(const index of [0,Math.floor(count/2),count-1,23,24,25,count-2]){
      await p.evaluate(async text=>{
        loadFile({name:'Moon.md',text});await document.fonts.ready;
      },text);
      assert.equal(await q('#paper blockquote strong').count(),count);
      const word=q('#paper blockquote strong').nth(index);
      await word.scrollIntoViewIfNeeded();
      const box=await word.boundingBox();
      await p.mouse.click(box.x+1,box.y+box.height/2);
      const sample=await p.evaluate(async i=>{
        const twoFramesMs=await window.painted,field=active.field;
        const target=paper.querySelectorAll('blockquote em')[i];
        return {row:i,focusMs:window.focused,twoFramesMs,fieldUnits:field.value.length,
          formatted:!!active.node.querySelector('.mac-structured blockquote'),
          at:active.start+field.selectionStart,top:target?.getBoundingClientRect().top};
      },index);
      const pos=text.indexOf(rows[index])+rows[index].indexOf('echo');
      const shift=sample.top==null?null:Math.abs(box.y-sample.top);
      const exact=sample.at===pos;
      await k.insertText('溪');
      const correct=await p.evaluate(({text,pos})=>serialized()===text.slice(0,pos)+'溪'+text.slice(pos),{text,pos});
      await k.press('Meta+z');
      const undo=await p.evaluate(text=>serialized()===text,text);
      if(!observe){
        assert.ok(sample.formatted&&sample.fieldUnits<=4096&&shift!=null&&shift<2,JSON.stringify(sample));
        assert.ok(exact&&correct&&undo);
      }
      assert.ok(sample.focusMs!=null&&sample.focusMs>=0&&sample.twoFramesMs>=sample.focusMs);
      samples.push({...sample,shift,exact,correct,undo});
      await k.press('Escape');
    }
    const median=key=>samples.map(s=>s[key]).sort((a,b)=>a-b)[Math.floor(samples.length/2)];
    console.log(JSON.stringify({version,count,focusMedianMs:median('focusMs'),twoFramesMedianMs:median('twoFramesMs'),
      formatted:samples.filter(s=>s.formatted).length,largestField:Math.max(...samples.map(s=>s.fieldUnits)),samples}));
  }
},{width:800,height:740});
