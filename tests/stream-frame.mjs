import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async p=>{
  const result=await p.evaluate(()=>{
    const core=new WebAssembly.Instance(editorModule).exports;
    const legacy={memory:core.memory,input:core.input,length:core.length,execute:core.execute};
    let frames=0;
    const old=connect(legacy);
    const fast=connect({...legacy,execute_scan(){frames++;return core.execute_scan()}});
    function invoke(fn,request){
      try{return fn(request)}catch(error){return {error:error.message}}
    }
    const parts=['\ufeff首行🌏\n~~','~rust\r\n# fake\n','~~~\n\n| 甲 | 乙 |\r\n','| --- | --- |\n',
      '| A | B |\r\n','', ' | C | D |\n\n$$\n','E=mc^2\n$$\n', '尾部\\\u0000'];
    const rows=parts.map((text,page)=>({page,text,offset:page*65536,next:(page+1)*65536}));
    function compare(pages,cursor=null){
      const request={op:'scanContext',pages,cursor};
      const a=invoke(old,request),b=invoke(fast,request);
      const sorted=v=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?
        Object.fromEntries(Object.entries(x).sort(([a],[b])=>a.localeCompare(b))):x);
      if(sorted(a)!==sorted(b))throw Error('scanner projections differ');
      return b;
    }
    for(let width=1;width<=4;width++){
      let cursor=null;
      for(let i=0;i<rows.length;i+=width){
        const out=compare(rows.slice(i,i+width),cursor);
        if(!out.cursor)throw Error(out.error);
        cursor=out.cursor;
      }
    }
    const wrong=compare([{page:1,text:'bad sequence'}]).error;
    const before=frames;
    compare([]);
    compare(rows.slice(0,5));
    compare([{page:0,text:'x'.repeat(300000)}]);
    const invalid=compare([{page:0,text:'\udfff'}]).error;
    return {before,frames,wrong,invalid};
  });
  assert.equal(result.before,21);
  assert.equal(result.frames,result.before);
  assert.match(result.wrong,/连续/);
  assert.match(result.invalid,/请求/);
});

await test(async p=>{
  const result=await p.evaluate(async()=>{
    const file=new File(['\ufeff'+'x'.repeat(PAGE-4)+'🌏\r\n~~~rust\n'+
      '# 示例\r\n'.repeat(20000)],'scan.md');
    const frames=new Map();
    const pages=await readWebPages(file,0,3,frames);
    if(frames.size!==3||pages.some(p=>Object.hasOwn(p,'body')))throw Error('unexpected buffer lifetime');
    const core=new WebAssembly.Instance(editorModule).exports;
    const encoder=new TextEncoder(),decoder=new TextDecoder(),encoded=[];
    const counting={encode(s){encoded.push(s.length);return encoder.encode(s)}};
    function scan(pages){
      const req={op:'scanContext',pages,[streamFrameData]:frames};
      const ptr=streamScanFrame(core,counting,req);
      return JSON.parse(decoder.decode(new Uint8Array(core.memory.buffer,ptr,core.length()))).ok;
    }
    const original=scan(pages),unmodified=encoded.length;
    encoded.length=0;
    const changed=pages.map(p=>p.page===1?{...p,text:'\n普通正文\n'}:p);
    const updated=scan(changed);
    return {unmodified,encoded:encoded.length,first:original.pages[2].language,last:updated.pages[2].language,
      expected:call({op:'scanContext',pages:changed}),updated};
  });
  assert.equal(result.unmodified,1);
  assert.equal(result.encoded,2);
  assert.equal(result.first,'rust');
  assert.equal(result.last,'');
  assert.deepEqual(result.updated,result.expected);
});
console.log('WASM UTF-8 and JSON scans agree on checkpoints, errors, fallbacks, reused bytes and edited overlays');
