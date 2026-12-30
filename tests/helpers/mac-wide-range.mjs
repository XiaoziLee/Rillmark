import assert from 'node:assert/strict';
import {macStreamProse} from './mac-stream-prose.mjs';

// Put either end of a reproducible, >1 MiB selection in the three-page
// viewport. Keep independent raw-file and normalized offsets for each test.
export async function macWideRange(p,k,q,extra=[]){
  p.setDefaultTimeout(12000);
  const n=18,bytes=65536;
  const rows=['### Heading','North shore in May','> Blue sky over the quiet lake',
    '- [x] Bright waters on the river','South bank below the bridge',...extra];
  const head=rows.join('\n\n')+'\n\n';
  const pages=Array.from({length:n+2},(_,i)=>{
    const lead=(i?'':'\ufeff')+(i===n||!i?head:'Dock '+i+'\n\n').replaceAll('\n','\r\n');
    const room=bytes-Buffer.byteLength(lead)-4;
    const fill='green leaves\r\n\r\n';
    return lead+fill.repeat(Math.floor(room/fill.length))+'w'.repeat(room%fill.length)+'\r\n\r\n';
  });
  const raw=pages.join('');
  const {ready,select,replace}=await macStreamProse(p,k,q,raw,pages.length);
  await p.evaluate(async()=>{window.sourceDisk=new TextDecoder('utf-8',{ignoreBOM:true}).decode(await disk.arrayBuffer())});
  const plain=s=>s.replace(/^\ufeff/,'').replaceAll('\r\n','\n');
  const index=({page,offset})=>pages.slice(0,page).join('').length+(page?0:1)+
    plain(pages[page]).slice(0,offset).replaceAll('\n','\r\n').length;
  const bounds=(a,b)=>[index(a),index(b)].sort((x,y)=>x-y);
  const start=async(anchor,focus)=>{
    await p.evaluate(async focus=>{
      await flow.jump(focus,focus,false);
      const store=flow.store;
      if(!window.requests){
        const original=store.fetch;
        window.requests=[];
        store.fetch=(first,count,...args)=>{requests.push([first,count]);return original(first,count,...args)};
      }
    },focus);
    await select(anchor,focus);
    await p.evaluate(()=>{requests.length=0});
  };
  async function check(anchor,focus){
    const [a,b]=bounds(anchor,focus);
    const actual=await p.evaluate(([a,b])=>{
      const s=streamSelection.current;
      const expected=sourceDisk.slice(a,b).replaceAll('\r\n','\n');
      return [s?.anchor,s?.focus,s?.data?.text===expected,document.activeElement.id,dirty,pageEdits.size];
    },[a,b]);
    assert.deepEqual(actual,[anchor,focus,true,'stream-selection',false,0]);
  }
  const change=async(a,b,value)=>{
    await replace(...bounds(a,b),value);
    await check(a,b);
  };
  async function away(){
    await p.evaluate(()=>{
      window.priorRecords=streamSelection.current.data.records;
      scrollPane.scrollTop=scrollPane.scrollHeight;
    });
    await p.waitForFunction(()=>!flow.reading&&flow.store.pieces.at(-1).page===flow.store.total-1);
    assert.equal(await p.evaluate(()=>flow.store.local(streamSelection.current.focus)),null);
  }
  return {start,ready,check,change,n,rows,head,pages,plain,away};
}
