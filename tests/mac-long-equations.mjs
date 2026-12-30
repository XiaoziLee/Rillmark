import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// Read back Mac page deltas without providing an index or any other pages.
// A stale click on a repeated expression must not find its first occurrence.
async function exercise(left,right,tight){
await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(15000);
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const formula=String.raw`\frac{1}{\sqrt{x+1}}`;
  const term=left+formula+right;
  const piece=tight?'首段'+term+'，与中文输入响应。':'首段 '+term+' 与中文输入响应。👩🏽‍💻 ';
  const body=piece.repeat(650);
  let text='\ufeff'+body+'\r\n\r\n后记\r结尾🌕\n';
  text=text.padEnd(65536-Buffer.byteLength(text)+text.length,'z');
  assert.equal(Buffer.byteLength(text),65536);
  await p.evaluate(text=>rillNative({type:'opened',name:'River.md',documentId:19,
    large:true,page:0,offset:0,next:PAGE,size:40*PAGE,text}),text);
  await q('#paper mfrac').first().waitFor();
  const first=await p.evaluate(()=>blocks[0].end);
  assert.ok(first>=384&&first<768,first);
  assert.equal(body.slice(0,first).split(formula).length-1,16);
  assert.equal(await q('.flow-run').first().locator('mfrac').count(),body.slice(0,first).split(formula).length-1);
  // Identical Markdown and page bounds. Only the equation setting changes.
  const lengths=await p.evaluate(()=>{
    state.inline=false;draw(0);
    const source=active.field.value.length;
    state.inline=true;draw(0);
    return [source,active.field.value.length];
  });
  assert.ok(lengths[0]>3900);assert.equal(lengths[1],first);
  await k.press('Meta+/');await p.waitForFunction(()=>state.raw&&active?.field);
  assert.equal((await f.inputValue()).length,lengths[0]);
  await k.press('Meta+/');await p.waitForFunction(()=>!state.raw&&active?.field);
  assert.equal(await f.inputValue(),body.slice(0,first));
  await p.evaluate(()=>draw());
  // Scroll several screens and select a visible fraction. Independently
  // calculate the source position from the owning block and expression index.
  for(let i=0;i<8;i++){
    await p.evaluate(()=>new Promise(resolve=>{
      scrollPane.scrollTop+=380;
      requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()));
    }));
  }
  const {at,x,y}=await p.evaluate(({term,width})=>{
    const box=scrollPane.getBoundingClientRect();
    for(const b of blocks){
      const items=[...b.node.querySelectorAll('math')];
      for(const [index,math] of items.entries()){
        const r=math.getBoundingClientRect();
        if(r.top<box.top+80||r.bottom>box.bottom-60)continue;
        const src=state.text.slice(b.start,b.end);
        let start=-1;
        for(let i=0;i<=index;i++){
          start=src.indexOf(term,start+1);
          if(start<0)throw Error('visible formula has no source');
        }
        window.neighbour=blocks.find(other=>other!==b&&other.node.querySelector('math')&&
          other.node.getBoundingClientRect().top<box.bottom+80&&
          other.node.getBoundingClientRect().bottom>box.top-80)?.node.querySelector('math');
        return {at:b.start+start+width,x:r.x+r.width/2,y:r.y+r.height/2};
      }
    }
  },{term,width:left.length});
  assert.ok(at>first*2);
  await p.mouse.click(x,y);
  const focus=()=>p.evaluate(()=>{
    const field=active.field;
    return [active.start+field.selectionStart,field.value.slice(field.selectionStart,field.selectionEnd),
      document.activeElement===field];
  });
  assert.deepEqual(await focus(),[at,formula,true]);
  assert.ok(await p.evaluate(()=>neighbour?.isConnected),'retain the adjacent typeset expression');
  await k.insertText('y^3');
  const replace=value=>text.slice(0,at+1)+value+text.slice(at+1+formula.length);
  const check=async value=>{
    const patch=await p.evaluate(()=>sortedPatches().map(({page,original,text})=>({page,original,text})));
    assert.ok(patch.length===1&&patch[0].page===0&&patch[0].original===text&&patch[0].text===replace(value));
  };
  await check('y^3');
  await k.press('Meta+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  assert.deepEqual(await focus(),[at,formula,true]);
  await k.press('Backspace');await check('');
  await k.press('Meta+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  await k.press('Meta+Shift+z');
  await p.waitForFunction(()=>dirty&&pageEdits.size===1);
  await check('');
  await k.press('Meta+s');
  const saved=await p.evaluate(()=>sent.filter(m=>m.op==='savePages').at(-1)?.patches);
  assert.ok(saved?.length===1&&saved[0].page===0&&saved[0].original===text&&saved[0].text===replace(''));
});
}
await exercise('$','$',false);
await exercise('\\(','\\)',true);
await exercise('$','$',true);
console.log('Mac repeated equation click, cache modes, replacement, deletion, undo and exact page save');
