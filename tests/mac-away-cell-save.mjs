import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCellFile} from './helpers/mac-cell-file.mjs';
import {startPreedit} from './helpers/preedit.mjs';

for(const fragment of [false,true])for(const lines of [false,true])await test(async(p,k,f,q)=>{
  const {cell,prefix,raw,away,first}=await macCellFile(p,q,fragment,lines);
  const original=await p.evaluate(()=>disk.text());
  const select=()=>cell.evaluate((t,n)=>t.setSelectionRange(n+1,n+3,'backward'),prefix.length);
  const source=original.replace('| '+raw+'v1 | t1 |','| '+raw+'春🌙秋 | t1 |');
  await cell.fill(prefix+'春🌙秋');await select();
  const begin=async()=>{
    await away();
    await k.press(fragment?'Meta+s':'Control+s');
    const snapshot=await p.evaluate(()=>{
      const request=messages.filter(m=>m.op==='liveSavePages').at(-1);
      if(!request)return;
      const {id,documentId}=request;
      rillNative({type:'liveSave',status:'prepared',id,documentId});
      const current=messages.filter(m=>m.op==='finishLiveSave').at(-1);
      const t=document.activeElement;
      return [current?.page,current?.patches,t.id,t.value,t.selectionStart,t.selectionEnd,t.selectionDirection];
    });
    assert.deepEqual(snapshot,[0,[],'mac-save-input',prefix+'春🌙秋',prefix.length+1,prefix.length+3,'backward']);
  };
  const finish=async ok=>p.evaluate(async ok=>{
    const {id,documentId,patches}=messages.filter(m=>m.op==='liveSavePages').at(-1);
    if(!ok)return rillNative({type:'liveSave',status:'failed',id,documentId,message:'模拟写入失败'});
    const [patch]=patches;
    disk=new File([patch.text,disk.slice(new Blob([patch.original]).size)],disk.name);
    rillNative({...await readWebPage(disk,0),type:'opened',saved:true,documentId:documentId+1,liveSave:true,
      live:{id,documentId,positions:[{from:0,page:0,offset:0}],patches:[]}});
  },ok);
  const restored=async()=>{
    await cell.waitFor();
    assert.deepEqual(await cell.evaluate(t=>[t.value,t.selectionStart,t.selectionEnd,t.selectionDirection,t.dataset.col]),
      [prefix+'春🌙秋',prefix.length+1,prefix.length+3,'backward','1']);
  };
  await begin();
  await k.insertText('雨|林');await finish(false);
  await cell.waitFor();
  assert.equal(await cell.inputValue(),prefix+'春雨|林秋');
  assert.ok(await p.evaluate(whole=>dirty&&state.text.includes('春雨\\|林秋')&&whole===sortedPatches()[0].original,first));
  assert.ok(await p.evaluate(async s=>(await disk.text())===s,original));
  await k.press('Meta+z');await restored();
  await begin();
  if(fragment){
    const ime=await startPreedit(p);
    await ime.compose('hu');await finish(true);
    assert.equal(await p.evaluate(()=>document.activeElement.id),'mac-save-input');
    await ime.commit('湖');
  }else{
    // With no late input the reader must stay at the last page.
    await finish(true);
    await p.waitForFunction(()=>!pageBusy&&!pendingSave&&!flow.reading&&!active&&
      flow.parkedField===document.activeElement&&scrollPane.scrollTop+scrollPane.clientHeight>=scrollPane.scrollHeight-2);
    await k.insertText('湖');
  }
  await cell.waitFor();
  assert.equal(await cell.inputValue(),prefix+'春湖秋');
  const check=async now=>assert.ok(await p.evaluate(async({now,source})=>{
    const [patch,...extra]=sortedPatches();
    if(!dirty||extra.length||patch?.page!==0||await disk.text()!==source)return false;
    return patch.text+source.slice(patch.original.length)===now&&source.startsWith(patch.original);
  },{now,source}));
  await check(source.replace('春🌙秋','春湖秋'));
  await k.press('Meta+z');await restored();
  assert.ok(await p.evaluate(()=>!dirty&&!pageEdits.size));
  await k.press('Meta+Shift+z');await check(source.replace('春🌙秋','春湖秋'));
});
console.log('Saving away from a Mac cell preserves the reader, exact selection, marked replacement, draft and failed commit');
