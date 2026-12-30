import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const head='卷首\n\n',intro='图集 ![潮水][c302] **潮汐** 正文';
  const text=head+intro+'\n\n'+Array.from({length:1800},(_,i)=>
    '[c'+i+']: ./assets/shore-'+i+'.png "Over the sea, under the sky, along the river"').join('\n');
  await p.evaluate(({text,pos})=>{
    const old=call;window.scans=0;
    call=r=>{if(r.op==='scanReferences')scans++;return old(r)};
    loadFile({name:'Shore.md',text});
    const c=document.createElement('canvas');c.width=40;c.height=28;
    receiveImage('./assets/shore-302.png',c.toDataURL());
    draw(pos);
    window.image=paper.querySelector('.inline-sheet img');
  },{text,pos:head.length+intro.length});
  await k.type('abcdefghijklmnopqrstuvwxyz');
  assert.deepEqual(await p.evaluate(()=>[scans,image.isConnected,image.dataset.path,serialized()]),
    [1,true,'./assets/shore-302.png',text.replace(intro,intro+'abcdefghijklmnopqrstuvwxyz')]);
  await k.press('Meta+z');
  assert.ok(await p.evaluate(text=>serialized()===text&&!dirty,text));
  // Simulate an equal-length update on either side without replacing the
  // active block. A length-only key would keep the stale destination.
  const checks=await p.evaluate(()=>{
    const current=state.text,owner=active;
    try{
      const read=()=>inlineReferences(owner.field.value).c302[0];
      const first=read(),count=scans;
      state.text=state.text.replace('shore-302.png','delta-302.png');
      const next=read();
      state.text=state.text.replace('卷首','序章');
      const unchanged=read();
      const fresh=scans-count;
      const value='正文 ![图][c302]\n\n[c302]: ./local.png';
      state.text=value+'\n\n'+state.text;
      active={block:{kind:'paragraph'},field:{value},start:0,end:value.length};
      const inside=inlineReferences(value).c302[0];
      return [first,next,unchanged,fresh,inside,!!active.pictureCatalog];
    }finally{state.text=current;active=owner}
  });
  assert.deepEqual(checks,['./assets/shore-302.png','./assets/delta-302.png','./assets/delta-302.png',2,'./local.png',false]);
});
console.log('A Mac paragraph reuses 1,800 image definitions and invalidates them when either flank or the block structure changes');
