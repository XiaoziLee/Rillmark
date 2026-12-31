const {test}=require('node:test');
const {runInNewContext}=require('node:vm');
const {readFileSync}=require('node:fs');
const assert=require('node:assert/strict');
const PAGE=65536;
const pagePlain=(raw,page)=>(page?raw:raw.replace(/^\ufeff/,'')).replace(/\r\n?/g,'\n');
const {bookmark,target,delta,continuedWheel,visits}=runInNewContext(readFileSync('ui/stream-reading.js','utf8')+'\nstreamReading',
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
test('an offscreen edit keeps wheel motion only for its original field',()=>{
  const owner={start:14};
  const mark={...track,owner,pos:351,dy:-4,held:1900};
  const next={...track,top:track.top+600};
  assert.equal(continuedWheel(mark,next,2500,owner).dy,-2504);
  for(const other of [null,undefined,{...owner}]){
    assert.equal(continuedWheel(mark,next,2500,other),undefined);
    assert.equal(continuedWheel({...mark,owner:other},next,2500,owner),undefined);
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
test('adjacent reads preserve the actual scrolled and held pixels in either direction',()=>{
  const begin={top:46400,dy:-18,pos:2048,glyph:true,width:755,height:690,raw:false,span:7480000};
  for(const sign of [-1,1]){
    const mark={...begin,held:sign*3500};
    const view={...begin,top:begin.top+sign*2080};
    const wheel=sign*5580;
    assert.deepEqual({...continuedWheel(mark,view,wheel)},{pos:2048,dy:-18-sign*5580,glyph:true});
    for(const changed of [{width:800},{height:810},{raw:true},{top:0},{top:view.span},
      {top:begin.top+sign*25600}])assert.equal(continuedWheel(mark,{...view,...changed},wheel),undefined);
    for(const amount of [0,-wheel,sign*120])assert.equal(continuedWheel(mark,view,amount),undefined);
  }
});
