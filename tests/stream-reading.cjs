const {test}=require('node:test');
const {runInNewContext}=require('node:vm');
const {readFileSync}=require('node:fs');
const assert=require('node:assert/strict');
const PAGE=65536;
const pagePlain=(raw,page)=>(page?raw:raw.replace(/^\ufeff/,'')).replace(/\r\n?/g,'\n');
const {bookmark,target}=runInNewContext(readFileSync('ui/stream-reading.js','utf8')+'\nstreamReading',
  {TextEncoder,TextDecoder,PAGE,pagePlain});
const raw='🌙\r\n\r\n河畔的第一段。',text=pagePlain(raw,1);
const source={text,point:offset=>({page:1,offset}),pieces:[{page:1,entry:{offset:PAGE}}]};
const view={pos:4,dy:-3,glyph:true};
const entry=(text,offset,page=1)=>({text,offset,next:offset+Buffer.byteLength(text),page});
test('a shifted page origin counts UTF-8 bytes until it can switch to normalized UTF-16',()=>{
  for(const prefix of ['溪流\r\n','🌱','e\u0301']){
    const snapshot=new Map([[0,{page:0,offset:0,next:PAGE,text:'p'.repeat(PAGE)+prefix}]]);
    const mark=bookmark(source,view,snapshot);
    assert.equal(mark.byte,PAGE+Buffer.byteLength(prefix));
    const result=target(mark,[],3).locate([entry(prefix+raw,PAGE)],new Map());
    assert.deepEqual({...result},{...view,pos:view.pos+pagePlain(prefix,1).length});
  }
});
test('the native map wins after a second change in the same output page',()=>{
  const mark=bookmark(source,view,new Map());
  const mapped=target(mark,[{from:1,page:0,offset:3}],2);
  const records=[entry('\ufeffx'+raw,0,0)];
  const edits=new Map([[0,{text:'\ufeff🌱\r\n'+raw}]]);
  assert.equal(mapped.page,0);
  assert.deepEqual({...mapped.locate(records,edits)},{...view,pos:7});
  assert.equal(mapped.locate(records,new Map()),undefined);
});
test('a missing page, broken UTF-8 boundary or stale sample cancels the reading jump',()=>{
  const mark=bookmark(source,view,new Map());
  for(const row of [entry(raw,PAGE+10),entry(raw,PAGE-1),entry(raw.replace('河','云'),PAGE)])
    assert.equal(target(mark,[],3).locate([row],new Map()),undefined);
});
