import assert from 'node:assert/strict';
import {test} from './browser.mjs';

const ending='\r\n';
for(const table of [true,false]){
  await test(async(p,k,f,q)=>{
    p.setDefaultTimeout(12000);
    await p.addInitScript(()=>{
      window.__rillMac=true;window.sent=[];
      window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
    });
    await p.reload();await q('body[data-ready]').waitFor();
    const intro='Early note.';
    const heading='| City | Day |\n| ---- | --- |';
    const block=table?heading+'\n'+'| River | Morning |\n'.repeat(1350):
      '~~~rust\n'+'let a = 1234;\n'.repeat(1720)+'~~~\n';
    const body=intro+'\n\n'+block+'\nFinal line.\n\n';
    const raw='\ufeff'+body.replaceAll('\n',ending);
    const text=raw+'a'.repeat(65536-Buffer.byteLength(raw));
    const shift='清晨🌙';
    const edited=text.replace(intro,shift+intro);
    await p.evaluate(text=>{
      rillNative({type:'opened',name:'Notes.md',documentId:12,
        large:true,page:0,offset:0,next:PAGE,size:72*PAGE,text});
      draw(0);window.owner=active.field;
    },text);
    assert.equal(await f.inputValue(),intro);
    const details=()=>p.evaluate(()=>blocks.filter(b=>b.kind==='code'||b.kind==='table-fragment').map(b=>({
      start:b.start,origin:(b.gridPart||b.literal?.codeOrigin)?.blockStart,
      title:b.gridPart?.header,repeat:b.gridPart?.repeated,marker:b.literal?.codeOrigin?.marker,
      lang:b.node.querySelector('code')?.className,
      shown:b.node.querySelector('th')?.textContent,key:b.node.querySelector('.table')?.streamOrigin?.offset,
    })));
    const original=await details();
    assert.ok(original.length>0&&original[0].origin===intro.length+2);
    await k.insertText(shift);
    const expected=intro.length+2+shift.length;
    const mounted=await details();
    assert.ok(mounted.length>0&&mounted.every(row=>row.origin===expected),JSON.stringify(mounted));
    if(table)assert.equal(mounted[0].key,expected);
    // Keep the first input focused. A newly mounted continuation has to
    // use the new opener offset without an intervening full document draw.
    const advance=()=>p.evaluate(()=>new Promise(done=>{
      scrollPane.scrollTop+=645;
      requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)));
    }));
    let later=[];
    for(let i=0;i<28&&!later.length;i++){
      await advance();
      later=(await details()).filter(row=>row.start>mounted.at(-1).start);
    }
    assert.ok(later.length);
    for(const row of later){
      assert.equal(row.origin,expected);
      if(table){
        assert.equal(row.title,heading);
        assert.ok(row.repeat);
        assert.equal(row.shown,'City');
      }else{
        assert.equal(row.marker,'~');
        assert.match(row.lang,/rust/);
      }
    }
    assert.ok(await p.evaluate(text=>document.activeElement===owner&&active.field===owner&&
      pageEdits.size===1&&sortedPatches()[0].text===text,edited));
    await k.press('Meta+z');await p.waitForFunction(()=>!dirty&&!pageEdits.size);
    assert.ok(await p.evaluate(text=>state.text===pagePlain(text,0),text));
    await k.press('Meta+Shift+z');await p.waitForFunction(()=>dirty&&pageEdits.size===1);
    await k.press('Meta+s');
    const patch=await p.evaluate(()=>sent.find(m=>m.op==='savePages')?.patches);
    assert.ok(patch?.length===1&&patch[0].page===0&&patch[0].original===text&&patch[0].text===edited);
  });
}

// Empty and refill the entire first fragment. It now shares its starting
// offset with the successor, even when that successor has been unmounted.
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const before='a'.repeat(4096),next='👩🏽‍💻',tail='b'.repeat(55000);
  const body=before+next+tail;
  const text=body.padEnd(65536-Buffer.byteLength(body)+body.length,'c');
  await p.evaluate(text=>{
    rillNative({type:'opened',name:'June.md',documentId:2,
      large:true,page:0,offset:0,next:PAGE,size:72*PAGE,text});
    draw(0);
  },text);
  assert.equal(await f.inputValue(),before);
  await f.fill('');
  await k.insertText('乙');
  await p.evaluate(()=>{scrollPane.scrollTop=14500});
  await p.waitForFunction(()=>active?.field===document.activeElement&&blocks[1]?.start>5000);
  const adjacent=await p.evaluate(()=>{
    const next=flow.adjacent(active.block,false);
    return [active.start,active.end,next.start,state.text.slice(next.start,next.start+7)];
  });
  assert.deepEqual(adjacent,[0,1,1,next]);
  await k.press('Delete');
  assert.ok(await p.evaluate(text=>sortedPatches()[0].text===text,'乙'+text.slice(before.length+next.length)));
  await k.press('Meta+z');await p.waitForFunction(()=>!flow.reading);
  assert.ok(await p.evaluate(text=>state.text===text,'乙'+text.slice(before.length)));
});
console.log('Mac tables and code maintain their source origins when earlier edits shift later fragments');
