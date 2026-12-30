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
  // An explicit sequence continues beyond this window. Rewriting just the
  // visible part would introduce a duplicate or a gap at the unseen edge.
  const line=n=>n+'. Stream '+n+' **水** 🌙';
  const raw='\ufeff'+Array.from({length:17050},(_,i)=>line(i+1)+(i%3?'\r\n':'\n')).join('');
  const source=Buffer.from(raw);
  async function check(expected,at){
    const [changes,where,plain]=await p.evaluate(()=>[sortedPatches(),active.start+active.field.selectionStart,
      active.field===document.activeElement&&!!active.node.querySelector('ol')]);
    const parts=[];
    let offset=0;
    for(const edit of changes){
      assert.ok(edit.offset>=offset);
      assert.ok(source.subarray(edit.offset,edit.next).equals(Buffer.from(edit.original)));
      parts.push(source.subarray(offset,edit.offset),Buffer.from(edit.text));
      offset=edit.next;
    }
    parts.push(source.subarray(offset));
    assert.ok(Buffer.concat(parts).equals(Buffer.from(expected)),'unexpected change to file bytes');
    assert.equal(where,at);
    assert.ok(plain);
  }
  const [at,n]=await p.evaluate(async raw=>{
    window.disk=new File([raw],'Tide.md');
    rillNative({...await readWebPage(disk,0),type:'opened',documentId:71});
    await flow.jump({page:0,offset:20000},undefined,false);
    const {ranges}=call({op:'streamRanges',text:state.text,first:true,last:false,limit:4096});
    const at=ranges.filter(r=>r.kind==='list')[4].end-1;
    draw(at);
    return [at,Number(state.text.slice(state.text.lastIndexOf('\n',at-1)+1,at).split('.')[0])];
  },raw);
  assert.ok(n>100);
  const before=line(n),sep=n%3===1?'\n':'\r\n';
  const pair=before+sep+line(n+1);
  assert.ok(raw.includes(pair));
  const joined=raw.replace(pair,before+line(n+1).slice(String(n+1).length+2));
  await k.press('Delete');await check(joined,at);
  await k.press('Meta+z');await check(raw,at);
  await k.press('Meta+Shift+z');await check(joined,at);
  await k.press('Meta+z');await check(raw,at);
  await k.press('Enter');
  const insertion=(n+1)+'. ';
  const normalized=raw.replace(pair,before+'\n'+insertion+'\n'+line(n+1));
  const split=await p.evaluate(()=>sortedPatches());
  assert.equal(split.length,1);
  const actual=Buffer.concat([Buffer.from(split[0].text),source.subarray(split[0].next)]).toString();
  assert.equal(actual.replaceAll('\r\n','\n')===normalized.replaceAll('\r\n','\n'),true);
  assert.ok(actual.endsWith(raw.slice(raw.indexOf(pair)+pair.length)));
  await k.press('Meta+z');await check(raw,at);
  assert.equal(await p.evaluate(()=>pageEdits.size),0);
},{width:900,height:740});
console.log('List edits preserve unseen ordinals, mixed line endings, byte order mark, emoji and exact disk undo');
