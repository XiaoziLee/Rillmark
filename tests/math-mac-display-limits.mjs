import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const shape=async(kind,label)=>{
    const series=q('#paper math[display=block] .rm-series');
    await series.waitFor();
    const row=await series.evaluate(async node=>{
      await document.fonts.ready;
      const box=el=>el.getBoundingClientRect();
      const center=el=>box(el).left+box(el).width/2;
      const [op,...limits]=node.children;
      const tag=node.closest('math').querySelector('mtr>mtd:last-child mtext');
      return [node.localName,node.textContent,tag.textContent,
        Math.max(...limits.map(s=>Math.abs(center(op)-center(s)))),
        box(node).width,box(node).height,paper.scrollWidth-paper.clientWidth];
    });
    assert.deepEqual(row.slice(0,3),[kind,label,'(1)']);
    assert.ok(row[3]<.25&&row[6]<=1,JSON.stringify(row));
    return row.slice(4,6);
  };
  for(const [input,append,kind,start,end] of [
    ['\\sum_{i=10}','^{n-1}','munder','∑i=10','∑i=10n−1'],
    ['\\prod^{N+1}','_{j=-1}','mover','∏N+1','∏j=−1N+1']
  ]){
    const source='$$\n'+input+'\n$$';
    await p.evaluate(text=>loadFile({name:'Limits.md',text}),source);
    const closed=await shape(kind,start);
    await q('#paper math').click();await k.press('Meta+ArrowRight');
    assert.equal(await f.evaluate(el=>el.selectionStart),input.length+3);
    assert.deepEqual(await shape(kind,start),closed);
    await k.insertText(append);
    const both=await shape('munderover',end);
    assert.ok(both[1]>closed[1]);
    assert.equal(await p.evaluate(()=>serialized()),source.replace(input,input+append));
    await k.press('Meta+z');assert.deepEqual(await shape(kind,start),closed);
    await k.press('Meta+Shift+z');assert.deepEqual(await shape('munderover',end),both);
    await k.press('Escape');assert.deepEqual(await shape('munderover',end),both);
    await k.press('Meta+z');assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[source,false]);
  }
});
console.log('Mac sums and products keep only existing limits centered while typing, undoing and closing the preview');
