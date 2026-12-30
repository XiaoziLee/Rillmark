const {test}=require('node:test');
const {runInNewContext}=require('node:vm');
const {readFileSync}=require('node:fs');
const assert=require('node:assert/strict');
const PAGE=65536;
const pagePlain=(raw,page)=>(page?raw:raw.replace(/^\ufeff/,'')).replace(/\r\n?/g,'\n');
const {bookmark,target,delta,visits}=runInNewContext(readFileSync('ui/stream-reading.js','utf8')+'\nstreamReading',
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
const track={top:50000,span:100000,height:480,width:900,raw:false};
test('reading anchors respect the requested pixel delta, track fraction and explicit edges',()=>{
  assert.equal(delta(track,{...track,top:50025,span:80000}),25);
  assert.equal(delta(track,{...track,top:39985,span:80000}),-15);
  for(const change of [{top:0},{top:49999,span:50000},{top:49000},{width:880},{height:360}]){
    assert.equal(delta(track,{...track,...change}),undefined);
  }
  assert.equal(delta({...track,top:25},{...track,top:0}),undefined);
});
test('the eight latest reading positions expire on edit, stay in their own view and prefer the nearest stop',()=>{
  const map=visits();
  const mark=i=>({...track,top:3000*i,first:i,count:3,pos:i*100,dy:-12});
  for(let i=1;i<=9;i++)map.remember(mark(i));
  assert.equal(map.find(mark(1)),undefined);
  assert.equal(map.find(mark(2)).mark.first,2);
  assert.equal(map.find({...mark(9),raw:true}),undefined);
  map.remember({...mark(6),pos:768,top:18042});
  assert.equal(map.find({...mark(6),top:18005}).mark.pos,600);
  assert.equal(map.find({...mark(6),top:18040}).mark.pos,768);
  map.clear();assert.equal(map.find(mark(6)),undefined);
});
