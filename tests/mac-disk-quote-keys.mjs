import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;
    window.ipc={postMessage:async raw=>{
      const {op,id,first,count,documentId}=JSON.parse(raw);
      if(op==='readWindow')rillNative({id,documentId,type:'windowData',pages:await readWebPages(disk,first,count)});
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const page=65536,pattern='> **潮声** over 🌙\r\n>\n';
  const before='> Last wave 🌊',after='> First **tide**',gap='\r\n>\r\n';
  // Put the disk cut inside a four-byte glyph, a CRLF, the separator
  // and the right paragraph's prefix. Everything beyond page 3 is unseen.
  for(const delta of [-2,1,2,3,4,6]){
    const head='\ufeff'+pattern.repeat(2400);
    const fill=page-delta-Buffer.byteLength(head+before);
    const pad='> '+'x'.repeat(fill-6)+'\r\n>\n';
    const prefix=head+pad;
    const tail='\n>\n'+pattern.repeat(12500)+'\r\n# Last page\n';
    const raw=prefix+before+gap+after+tail;
    const original=Buffer.from(raw);
    assert.equal(Buffer.byteLength(prefix+before),page-delta);
    const joined=prefix+before+after.slice(2)+tail;
    const at=await p.evaluate(async({raw,id})=>{
      window.disk=new File([raw],'Shore.md');
      rillNative({...await readWebPage(disk,0),type:'opened',documentId:id});
      await flow.jump({page:1,offset:0},undefined,false);
      const at=state.text.indexOf('🌊')+2;
      draw(at);
      return at;
    },{raw,id:320+delta});
    assert.ok(at>30000);
    const check=async(expected,where)=>{
      const [changes,pos,quoted]=await p.evaluate(()=>[sortedPatches(),active.start+active.field.selectionStart,
        !!active.node.querySelector('.mac-quote-line .inline-caret')]);
      const chunks=[];
      let offset=0;
      for(const patch of changes){
        assert.ok(patch.offset>=offset);
        assert.ok(original.subarray(patch.offset,patch.next).equals(Buffer.from(patch.original)));
        chunks.push(original.subarray(offset,patch.offset),Buffer.from(patch.text));offset=patch.next;
      }
      chunks.push(original.subarray(offset));
      assert.ok(Buffer.concat(chunks).equals(Buffer.from(expected)),'file bytes differ at cut '+delta);
      assert.equal(pos,where);assert.ok(quoted,'caret at cut '+delta);
    };
    await check(raw,at);
    await k.press('Delete');await check(joined,at);
    await k.press('Meta+z');await check(raw,at);
    await k.press('ArrowRight');await check(raw,at+5);
    await k.press('Backspace');await check(joined,at);
    await k.press('Meta+z');await check(raw,at+5);
    await k.press('Meta+Shift+z');await check(joined,at);
    await k.insertText('光');await check(joined.replace('🌊','🌊光'),at+1);
    await k.press('Meta+z');await check(joined,at);
    await k.press('Meta+z');await check(raw,at+5);
    assert.equal(await p.evaluate(()=>pageEdits.size),0);
    await k.press('Escape');
  }
},{width:880,height:720});
console.log('Long quote edits preserve unseen bytes, BOM and mixed line endings at six different 64 KiB cuts');
