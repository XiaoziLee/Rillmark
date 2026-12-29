const {test}=require('node:test');
const {runInNewContext}=require('node:vm');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');

// Supply a single already parsed fragment. A view limit, a missing cell
// and a failed lookup must never authorize insertion into an unknown row.
function locate({source='| A |',text=source+'\n',last=false,blockEnd=text.length,step=1,
                 append=true,kind='table',partial=true,row=source}={}){
  const {locate}=runInNewContext(readFileSync('ui/stream-grid-path.js','utf8')+'\nstreamGridPath',{
    call:()=>({ranges:[{kind,partial,carried:true,start:0,end:blockEnd,blockStart:0,blockEnd}]}),
    splitStreamTables:ranges=>ranges,streamContext:()=>null
  });
  return locate(text,0,{source:row,col:0,step,append},{first:false,last,meta:{}})?.append;
}
test('last rendered row alone cannot establish an actual table end',()=>{
  for(const args of [{},{text:'| A |\n | B',blockEnd:6},{text:'| A |\n| B |\n',last:true},
      {row:'stale',last:true},{kind:'code',last:true},{partial:false,last:true},
      {last:true,append:false},{last:true,step:-1},{last:true,step:0}]){
    assert.equal(locate(args),undefined,JSON.stringify(args));
  }
});
test('a complete following line or physical EOF proves the end',()=>{
  for(const args of [{last:true},{last:true,text:'| A |'},
      {text:'| A |\n\n# heading',blockEnd:6}]){
    assert.equal(locate(args),true,JSON.stringify(args));
  }
});
