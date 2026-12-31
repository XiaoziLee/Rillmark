import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const token=String.raw`\frac{1}{t}`;
  const piece='🌊 Tide $'+token+'$ keep $\\badcontrol$ in the next reading run. ';
  const raw=piece.repeat(670),page=raw.padEnd(raw.length+65536-Buffer.byteLength(raw),'z');
  const at=await p.evaluate(({page,token})=>{
    rillNative({type:'opened',name:'Shelf.md',documentId:117,large:true,
      page:0,offset:0,next:PAGE,size:4096*PAGE,text:page});
    const block=blocks[1],pos=page.indexOf(token,block.start);
    draw(pos,pos+token.length,{still:true});
    const send=call;
    window.passes=[];
    call=req=>{
      const response=send(req);
      if(req.op==='mathRuns'&&!req.math.scan){
        const marks=response.map(group=>group.some(b=>b.html.includes('data-tex')));
        passes.push({slot:req.math.locateRun,marks,draft:req.math.runs.length===1&&
          req.math.runs[0].includes('RillmarkUnknownTeX')});
      }
      return response;
    };
    return pos;
  },{page,token});
  assert.ok(at>piece.length);
  const one=async change=>{
    await p.evaluate(()=>{passes.length=0});
    await change();
    const rows=await p.evaluate(()=>passes);
    const editing=rows.filter(row=>row.slot!=null);
    assert.equal(editing.length,1,JSON.stringify(rows));
    const [{slot,marks}]=editing;
    assert.ok(slot>0&&marks.length>2,JSON.stringify(rows));
    assert.deepEqual(marks,marks.map((_,i)=>i===slot));
    assert.equal(await q('#paper [data-tex],#paper [data-tex-issue]').count(),0);
  };
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),token);
  await one(()=>k.insertText('\\frac{3}{m}'));
  assert.equal(await q('.inline-preview mfrac').textContent(),'3m');
  const expected=page.slice(0,at)+'\\frac{3}{m}'+page.slice(at+token.length);
  assert.ok(await p.evaluate(value=>pageEdits.get(0).text===value,expected));
  const measurements=await p.evaluate(()=>{
    const trace=[];
    for(const text of ['\\badcontrol','\\frac{7}{s}']){
      const field=active.field,row=active.inlineEquation;
      passes.length=0;
      field.setRangeText(text,row.start,row.end,'end');
      field.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:text}));
      // A single-expression error preview must not re-run the batch.
      trace.push({batch:passes.filter(r=>r.slot!=null).length,drafts:passes.filter(r=>r.draft).length,
        calls:passes.length,issue:!!active.inlineEquation?.issue,
        live:paper.querySelector('.inline-preview mfrac')?.textContent??null});
    }
    return trace;
  });
  assert.deepEqual(measurements,[
    {batch:1,drafts:1,calls:2,issue:true,live:null},
    {batch:1,drafts:0,calls:1,issue:false,live:'7s'}
  ]);
  await p.evaluate(()=>draw());
  assert.equal(await q('#paper [data-tex],#paper [data-tex-issue]').count(),0);
  const reading=await q('#paper').textContent();
  assert.ok(reading.includes('7s')&&reading.includes('$\\badcontrol$'),reading.slice(0,350));
});
console.log('A Mac inline formula edit typesets the batch once and leaves neighboring errors in reading form');
