import {test} from './browser.mjs';
import assert from 'node:assert/strict';

// An equation split at a 64 KiB seam counts exactly once. The two inside
// the code fence are examples only. Automatic labels depend on a macro.
function fixture(forward){
  const size=65536;
  const blank='reading '.repeat(31)+'words.\n\n';
  const sheet=(before='',after='')=>{
    const length=size-before.length-after.length;
    const mid=blank.repeat(Math.floor((length-2)/blank.length));
    return before+mid+'x'.repeat(length-mid.length-2)+'\n\n'+after;
  };
  const start=forward?'See $\\eqref{last}$':'Start';
  const macro='$$\\newcommand{\\sq}[1]{#1^2}$$';
  const later='$$\\sq{z}\\label{last}$$';
  const first=start+'\n\n'+macro+'\n\n';
  const file=[
    sheet(first,'~~~text\n$$fake$$\n'),
    sheet('$$fake2$$\n~~~\n\n'),
    sheet('','$$\nx=1\\lab'),
    sheet('el{middle}\n$$\n\n'),
    sheet(),
    sheet('Start\n\n'+later+'\n\nSee $\\eqref{middle}$\n\n'),
    ...Array(29).fill(sheet())
  ];
  return {file,macroAt:first.indexOf(macro)+3,formulaAt:10};
}
async function open(page,data){
  await page.evaluate(async({file})=>{
    const blob=new File(file,'math-index.md');
    const slice=blob.slice.bind(blob);
    window.readEnds=[];
    blob.slice=(start,end,...rest)=>{
      readEnds.push(end);
      return slice(start,end,...rest);
    };
    state.inline=true;equationTags='all';
    await webPage(blob,0,true);
  },data);
}
// Hold back only the prefix. The editor must be usable before it arrives,
// then resolve the existing field in place when its source span still fits.
await test(async(p,k,f,q)=>{
  const data=fixture(false);
  await open(p,data);
  const initial=await p.evaluate(async offset=>{
    const store=flow.store,fetch=store.fetch;
    const gate=new Promise(resolve=>window.finishPrefix=resolve);
    store.fetch=async(first,...rest)=>{
      if(first===0)await gate;
      return fetch(first,...rest);
    };
    await flow.jump({page:5,offset});
    const field=window.editingFormula=active.field;
    field.setSelectionRange(6,7,'backward');
    return [active.block.kind,field.value,field===document.activeElement];
  },data.formulaAt);
  assert.deepEqual(initial,['context-pending','$$\\sq{z}\\label{last}$$',true]);
  assert.equal(await q('.equation-preview').count(),0);
  await p.evaluate(()=>finishPrefix());
  await q('.equation-preview msup').waitFor();
  assert.match(await q('.equation-preview').textContent(),/\(3\)/);
  assert.match(await q('[data-equation]').first().textContent(),/\(2\)/);
  assert.deepEqual(await p.evaluate(()=>[active.block.kind,active.field===editingFormula,
    active.field===document.activeElement,active.field.selectionStart,active.field.selectionEnd,
    active.field.selectionDirection,dirty,pageEdits.size]),['math',true,true,6,7,'backward',false,0]);
  await k.insertText('v');
  await q('.equation-preview msup mi').filter({hasText:'v'}).waitFor();
  assert.equal(await f.inputValue(),'$$\\sq{v}\\label{last}$$');
  await k.press('Control+z');
  await p.waitForFunction(()=>!pageEdits.size);
  assert.equal(await f.inputValue(),'$$\\sq{z}\\label{last}$$');
});
await test(async(p,k,f,q)=>{
  const data=fixture(false);
  await open(p,data);
  await q('.flow-run').first().waitFor();
  assert.equal(await p.evaluate(()=>readEnds.length),1);
  await p.evaluate(offset=>flow.jump({page:5,offset}),data.formulaAt);
  await q('.equation-preview msup').waitFor();
  assert.match(await q('.equation-preview').textContent(),/\(3\)/);
  assert.equal(await f.inputValue(),'$$\\sq{z}\\label{last}$$');
  assert.match(await q('[data-equation]').first().textContent(),/\(2\)/);
  assert.equal(await f.evaluate(el=>el.selectionStart),3);
  assert.ok(await p.evaluate(()=>Math.max(...readEnds)<10*PAGE));
  await p.evaluate(offset=>flow.jump({page:0,offset}),data.macroAt);
  await f.fill('$$\\newcommand{\\sq}[1]{#1_2}$$');
  await p.evaluate(offset=>flow.jump({page:5,offset}),data.formulaAt);
  await q('.equation-preview msub').waitFor();
  assert.match(await q('.equation-preview').textContent(),/\(3\)/);
  assert.equal(await p.evaluate(()=>pageEdits.size),1);
  await p.evaluate(()=>flow.jump({page:0,offset:0},undefined,false));
  await p.evaluate(()=>loadFile({name:'other.md',text:'$$\\sq{z}$$'}));
  assert.equal(await q('msub').count(),0);
});
await test(async(p,k,f,q)=>{
  const data=fixture(true);
  await open(p,data);
  await p.waitForFunction(()=>document.querySelector('[data-equation]')?.textContent==='(3)');
  assert.ok(await p.evaluate(()=>Math.max(...readEnds)<12*PAGE));
  assert.ok(await p.evaluate(()=>state.text.length<=3*PAGE&&!dirty));
});
// Native readIndex supplies only Markdown context, so a direct seek must
// obtain missing TeX in bounded readWindow batches without stealing focus.
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.ipc={postMessage(raw){
      const req=JSON.parse(raw);
      if(!['readWindow','readIndex'].includes(req.op))return;
      const {op,id,documentId,first,count}=req;
      const pages=Array.from({length:count},(_,i)=>op==='readIndex'?{page:first+i}:{
        page:first+i,text:window.sourceFile[first+i],offset:(first+i)*65536,next:(first+i+1)*65536});
      setTimeout(()=>window.rillNative({type:op==='readIndex'?'indexData':'windowData',id,documentId,pages}),5);
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(({file,formulaAt})=>{
    window.sourceFile=file;
    state.inline=true;equationTags='all';
    window.rillNative({type:'opened',documentId:42,large:true,name:'native.md',page:0,
      offset:0,next:PAGE,size:file.length*PAGE,text:file[0]});
    return flow.jump({page:5,offset:formulaAt});
  },fixture(false));
  await q('.equation-preview msup').waitFor();
  assert.match(await q('.equation-preview').textContent(),/\(3\)/);
  assert.equal(await f.evaluate(el=>el===document.activeElement&&el.selectionStart===3),true);
});
console.log('math prefix index, seam ownership, forward lookup, active caret and edit invalidation OK');
