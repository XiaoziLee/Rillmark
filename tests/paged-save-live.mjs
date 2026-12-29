import {startPreedit} from './helpers/preedit.mjs';
import {test} from './browser.mjs';
import assert from 'node:assert/strict';

const raw=value=>'\ufeff'+value+'\r\n\r\n'+'正文\n\n'.repeat(7000);
const file={type:'opened',name:'长文.txt',documentId:7,large:true,liveSave:true,
  size:65536*40+6,page:0,offset:0,next:65536,text:raw('开头')};
const patch=(original,text)=>({page:0,original:raw(original),text:raw(text)});
async function desktop(p){
  await p.addInitScript(()=>{
    window.requests=[];
    window.ipc={postMessage:raw=>requests.push(JSON.parse(raw))};
  });
  await p.reload();
  await p.waitForSelector('body[data-ready]');
  const sent=op=>p.evaluate(op=>requests.filter(r=>r.op===op),op);
  const reply=info=>p.evaluate(info=>rillNative(info),info);
  const signal=(id,status,additional={})=>reply({type:'liveSave',documentId:7,id,status,...additional});
  await reply(file);
  await p.keyboard.press('Control+Home');
  return {sent,reply,signal};
}
function committed(id,saved,current=saved){
  const changed=saved!==current;
  return {...file,saved:true,documentId:8,text:raw(saved),live:{id,documentId:7,
    positions:changed?[{from:0,page:0,offset:0}]:[],
    patches:changed?[{...patch(saved,current),offset:0,next:65536}]:[]}};
}

await test(async(p,k,f,q)=>{
  const {sent,reply,signal}=await desktop(p);
  await f.fill('快照');
  await q('#save').click();
  const [request]=await sent('liveSavePages'),{id}=request;
  assert.deepEqual(request,{op:'liveSavePages',id,documentId:7,page:0,patches:[patch('开头','快照')]});
  assert.ok(await f.isEditable());
  assert.ok(await q('#open').isDisabled()&&await q('#save-as').isDisabled());
  await k.press('Control+s');
  await k.press('Control+n');
  assert.equal((await sent('liveSavePages')).length,1);
  assert.equal(await q('dialog[open]').count(),0);
  await reply({type:'error',message:'其他请求'});
  await reply({type:'cancelled'});
  await signal(id,'prepared',{documentId:6});
  await signal(id+1,'failed');
  await reply(committed(id,'错误的早期回执'));
  assert.equal(await f.inputValue(),'快照');
  assert.equal((await sent('finishLiveSave')).length,0);
  await k.press('End');
  await k.insertText('😀');
  const {compose,commit}=await startPreedit(p);
  await compose('hou');
  await signal(id,'prepared');
  assert.ok(await f.isEditable());
  assert.equal((await sent('finishLiveSave')).length,0);
  await commit('后');
  await p.waitForFunction(()=>requests.some(r=>r.op==='finishLiveSave'));
  await signal(id,'prepared');
  const later='快照😀后',delta=patch('快照',later);
  assert.deepEqual(await sent('finishLiveSave'),[{op:'finishLiveSave',documentId:7,id,page:0,patches:[delta]}]);
  assert.deepEqual((await sent('draftPages')).at(-1).patches,[patch('开头',later)]);
  assert.ok(!await f.isEditable());
  await reply(committed(id+1,'错误的晚期回执'));
  await reply({type:'folderError',message:'其他请求'});
  assert.ok(!await f.isEditable());
  await reply(committed(id,'快照',later));
  assert.equal(await f.inputValue(),later);
  assert.equal(await f.evaluate(field=>field.selectionStart),later.length);
  assert.ok(await f.isEditable()&&await q('#save').isEnabled());
  assert.match(await q('#name').textContent(),/•/);
  assert.match(await q('#toast').textContent(),/后续输入仍未保存/);
  await reply(committed(id,'快照'));
  await k.press('Control+s');
  const next=(await sent('liveSavePages')).at(-1);
  assert.deepEqual(next,{...request,id:id+1,documentId:8,patches:[delta]});
  await signal(id+1,'prepared',{documentId:8});
  assert.deepEqual((await sent('finishLiveSave')).at(-1).patches,[]);
  const clean=committed(id+1,later);
  await reply({...clean,documentId:9,live:{...clean.live,documentId:8}});
  assert.equal(await q('#name').textContent(),file.name);
  assert.equal(await p.evaluate(()=>pageEdits.size),0);
  assert.equal(await f.inputValue(),later);
});

await test(async(p,k,f,q)=>{
  const {sent,reply,signal}=await desktop(p);
  await f.fill('首稿');
  await q('#save').click();
  await f.fill('续写');
  const [{id}]=await sent('liveSavePages');
  await q('#cancel-live-save').click();
  await signal(id,'prepared');
  assert.deepEqual(await sent('abortLiveSave'),[{op:'abortLiveSave',documentId:7,id}]);
  assert.equal((await sent('finishLiveSave')).length,0);
  await signal(id,'aborted');
  assert.ok(await q('#save').isEnabled()&&await f.isEditable());
  assert.equal(await f.inputValue(),'续写');
  await q('#save').click();
  await signal(id+1,'prepared');
  await signal(id+1,'failed',{message:'磁盘内容已变化'});
  assert.match(await q('#toast').textContent(),/磁盘内容已变化/);
  assert.ok(await f.isEditable()&&await q('#save-as').isEnabled());
  await q('#save-as').click();
  const [fallback]=await sent('savePages');
  assert.ok(fallback.asNew&&!await f.isEditable());
  assert.deepEqual(fallback.patches,[patch('开头','续写')]);
  await reply({type:'cancelled'});
  assert.equal(await f.inputValue(),'续写');
  await reply({...file,size:2*1024*1024+1});
  await k.press('Control+Home');
  await f.fill('短');
  await q('#save').click();
  assert.equal((await sent('liveSavePages')).length,2);
  assert.equal((await sent('savePages')).at(-1).asNew,false);
  assert.ok(!await f.isEditable());
});
await test(async(p,k,f,q)=>{
  const {sent,reply,signal}=await desktop(p);
  await f.evaluate(el=>el.setSelectionRange(el.value.length,el.value.length));
  await k.insertText('甲');
  await k.press('Control+s');
  const [{id}]=await sent('liveSavePages');
  await k.insertText('乙');
  await k.press('Control+z');
  assert.equal(await f.inputValue(),'开头甲');
  await k.press('Control+z');
  assert.equal(await f.inputValue(),'开头');
  assert.equal(await p.evaluate(()=>pageEdits.size),0);
  assert.equal((await sent('dirty')).at(-1).dirty,true);
  await signal(id,'prepared');
  assert.deepEqual((await sent('finishLiveSave')).at(-1).patches,[patch('开头甲','开头')]);
  await reply(committed(id,'开头甲','开头'));
  assert.match(await q('#name').textContent(),/•/);
  await k.press('Control+z');
  assert.equal(await f.inputValue(),'开头甲');
  assert.equal(await q('#name').textContent(),file.name);
  await k.press('Control+y');
  assert.equal(await f.inputValue(),'开头');
  assert.match(await q('#name').textContent(),/•/);
});

await test(async(p,k,f,q)=>{
  const {sent,reply,signal}=await desktop(p);
  await f.fill('快照');
  await q('#save').click();
  const [{id}]=await sent('liveSavePages');
  await f.fill('后续');
  await k.press('Control+End');
  const req=(await sent('readWindow')).at(-1);
  const tail={page:40,text:'结尾',offset:65536*40,next:file.size};
  await reply({type:'windowData',id:req.id,documentId:7,pages:[
    {page:39,text:'中间\n\n'.repeat(7000),offset:65536*39,next:tail.offset},tail]});
  await f.fill('结尾😀');
  await f.evaluate(input=>input.setSelectionRange(1,4,'backward'));
  await signal(id,'prepared');
  const deltas=[patch('快照','后续'),{page:40,original:tail.text,text:'结尾😀'}];
  assert.deepEqual((await sent('finishLiveSave')).at(-1).patches,deltas);
  await reply({...file,...tail,saved:true,documentId:8,live:{id,documentId:7,
    positions:[{from:0,page:0,offset:0},{from:40,page:40,offset:0}],
    patches:[{...deltas[0],offset:0,next:file.next},{...tail,...deltas[1]}]}});
  const edits=()=>p.evaluate(()=>[...pageEdits.keys()]);
  const selection=()=>f.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]);
  assert.deepEqual(await edits(),[0,40]);
  assert.deepEqual(await selection(),[1,4,'backward']);
  await k.press('Control+z');
  assert.equal(await f.inputValue(),'结尾');
  assert.deepEqual(await edits(),[]);
  await k.press('Control+y');
  assert.equal(await f.inputValue(),'结尾😀');
  assert.deepEqual(await edits(),[0,40]);
  assert.deepEqual(await selection(),[1,4,'backward']);
  await q('#save').click();
  assert.deepEqual((await sent('liveSavePages')).at(-1).patches,deltas);
});

// A user can move the selection while saving without making another edit
// there. Do not jump back to the snapshot's first modified page.
for(const continued of [false,true])await test(async(p,k,f,q)=>{
  const {sent,reply,signal}=await desktop(p);
  await f.fill('快照');
  await q('#save').click();
  const [{id}]=await sent('liveSavePages');
  if(continued)await f.fill('后续修改');
  await k.press('Control+End');
  const request=(await sent('readWindow')).at(-1);
  const tail={page:40,text:'甲😀乙丙',offset:40*65536,next:file.size};
  await reply({type:'windowData',documentId:7,id:request.id,pages:[
    {page:39,text:'中间\n\n'.repeat(6000),offset:39*65536,next:tail.offset},tail]});
  await f.evaluate(el=>el.setSelectionRange(1,5,'backward'));
  await signal(id,'prepared');
  const delta=continued?[patch('快照','后续修改')]:[];
  assert.deepEqual((await sent('finishLiveSave')).at(-1).patches,delta);
  assert.equal((await sent('finishLiveSave')).at(-1).page,40);
  const target={page:41,text:continued?'开头甲😀':'开头甲😀乙丙',offset:41*65536,next:42*65536};
  const oldPositions=continued?[{from:0,page:0,offset:0}]:[];
  await reply({...file,...target,documentId:8,saved:true,size:42*65536+(continued?6:0),
    live:{id,documentId:7,positions:[...oldPositions,{from:40,page:41,offset:2}],
      patches:delta.map(part=>({...part,offset:0,next:65536}))}});
  if(continued){
    await p.waitForFunction(()=>requests.some(r=>r.op==='readWindow'&&r.documentId===8&&r.first===42));
    const last=(await sent('readWindow')).find(r=>r.documentId===8&&r.first===42);
    await reply({type:'windowData',id:last.id,documentId:8,pages:[
      {page:42,text:'乙丙',offset:42*65536,next:42*65536+6}]});
  }
  await p.waitForFunction(()=>!pageBusy&&!!active?.field);
  assert.deepEqual(await f.evaluate(el=>[el.value.slice(el.selectionStart,el.selectionEnd),el.selectionDirection]),
    ['😀乙丙','backward']);
  assert.equal(await p.evaluate(()=>flow.cursor().page),41);
  assert.equal(await p.evaluate(()=>flow.cursor(true).page),continued?42:41);
  assert.deepEqual(await p.evaluate(()=>[...pageEdits.keys()]),continued?[0]:[]);
  assert.equal(await p.evaluate(()=>dirty),continued);
});

await test(async(p,k,f,q)=>{
  const {sent,signal}=await desktop(p);
  await f.fill('快照');
  await q('#save').click();
  const [{id}]=await sent('liveSavePages');
  // Model a batch edit that touched more than the bounded rebasing window.
  await p.evaluate(()=>{
    for(let page=1;page<=33;page++)pageEdits.set(page,{page,original:'原',text:'改',offset:65536*page,next:65536*(page+1)});
  });
  await signal(id,'prepared');
  assert.equal((await sent('finishLiveSave')).length,0);
  assert.deepEqual(await sent('abortLiveSave'),[{op:'abortLiveSave',documentId:7,id}]);
  await signal(id,'aborted');
  assert.match(await q('#toast').textContent(),/未替换原件/);
  assert.equal(await p.evaluate(()=>pageEdits.size),34);
  assert.ok(await f.isEditable()&&await q('#save').isEnabled());
});
console.log('Desktop live saves, IME, rebased undo/redo, limits, version isolation, retry, cancellation and fallback OK');
