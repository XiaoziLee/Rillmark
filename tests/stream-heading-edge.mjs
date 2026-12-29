import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,_k,_f,q)=>{
  p.setDefaultTimeout(15000);
  const cases=[
    ['标题','===','',false,false],
    ['#tag','===','',false,false],
    ['##标题','---','-',false,false],
    ['标题','---','',true,false],
    ['| 甲 |','| --- |','',false,false],
    ['甲 | 乙','--- | :---:','--',false,false],
    ['普通','下一段','',false,true],
    ['普通','x','',true,true],
    ['| 甲 |','| --- |','',false,true,true],
  ];
  for(const [index,[title,following,partial,includeBreak,change,raw=false]] of cases.entries()){
    if(index){await p.reload();await q('body[data-ready]').waitFor()}
    const start='\ufeff前言\r\n\r\n',head='\r\n\r\n触及\n\n'+title+'\r\n';
    const prefix=start+'a'.repeat(65536-Buffer.byteLength(start+head+partial));
    const result=await p.evaluate(async({prefix,head,title,following,change,includeBreak,partial,raw})=>{
      const rest=(following==='x'?following.repeat(10*65536):following)+'\r\n\r\n'+'尾'.repeat(720000);
      const source=prefix+head+rest;
      const expected=change?prefix+'\r\n\r\n## 触及\n\n## '+title+'\r\n'+rest:source;
      await webOpen(new File([source],'跨页分隔行.md'));
      state.raw=raw;
      const entry=await readWebPage(browserFile,0);
      const text=pagePlain(entry.text,0),start=text.indexOf('触及');
      const end=text.length-partial.length-Number(!includeBreak);
      streamSelection.select({page:0,offset:start},{page:0,offset:end});
      await applyHeading(2);
      const bytes=await patchedWebDocument(browserFile,sortedPatches()).arrayBuffer();
      const actual=new TextDecoder('utf-8',{ignoreBOM:true}).decode(bytes);
      return {dirty,same:actual===expected,selected:!!streamSelection.current?.data,note:$('#toast').textContent};
    },{prefix,head,title,following,change,includeBreak,partial,raw});
    assert.deepEqual([result.dirty,result.same,result.selected],[change,true,true],index+' '+result.note);
    if(!change)assert.match(result.note,/普通段落或井号标题/);
  }
});
console.log('Visual headings inspect the next physical line for Setext and table syntax across 64 KiB');
