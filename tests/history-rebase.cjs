// Exercise the real page map and undo recorder independently of WebView
// timing. The actual disk comparison runs in bench/history-threshold.mjs.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {runInNewContext}=require('node:vm');
const {readFileSync}=require('node:fs');
const source=['stream-store','segment-undo'].map(name=>readFileSync('ui/'+name+'.js','utf8')).join('\n');
function fixture(mac=false){
  const ranges=[],directions=[];
  const pageEdits=new Map(),pageChanged=[],pageReset=[],hooks={key:[]},jumps=[],notices=[],spans=[];
  const events=[],streamInput={pending:false,hold(){events.push('hold')},cancel(){this.pending=false;events.push('cancel')}};
  const recorder=runInNewContext(source+'\npageHistory',{
    __rillMac:mac,performance,TextEncoder,streamInput, hooks, pageEdits, pageChanged, pageReset,
    flow:{jump:(p,end)=>{ranges.push([p,end]);return jumps.push(p)}},streamSelection:{restore:span=>spans.push(span)},notify:m=>notices.push(m),editCommands:{history:()=>undefined,orient:d=>directions.push(d)},
    state:{large:true},pageBusy:false,composing:false,status:()=>{},
    pagePlain:(s,page)=>(page?s:s.replace(/^\ufeff/,'')).replace(/\r\n?/g,'\n'),
    paper:{addEventListener(){}}
  });
  const step=(key,modifiers={})=>hooks.key[0]({...modifiers,preventDefault(){},target:{closest(){return false}}},key,true);
  const value=()=>Array.from(pageEdits,([page,row])=>[page,row.text]).sort((a,b)=>a[0]-b[0]);
  return {ranges,directions,events,streamInput,recorder,pageChanged,pageEdits,step,value,notices,jumps,spans};
}
const saved=(page,original,text)=>({page,original,text,offset:page*65536,next:(page+1)*65536});
test('each state is compared with its neighbour, including a page returning to the saved bytes',()=>{
  const {recorder,step,value,jumps,pageEdits,notices}=fixture();
  const a=saved(0,'\ufeff首\r\n🌿','\ufeff首\r\n🌕');
  const b=saved(38,'末尾','已改');
  recorder.restoreHistory([[a],[a,b],[b]]);
  step('z');assert.deepEqual(value(),[[0,a.text]]);
  assert.equal(jumps[0].offset,2);
  step('z');assert.deepEqual(value(),[[0,a.text],[38,b.text]]);
  step('z');assert.deepEqual(value(),[[38,b.text]]);
  step('y');step('y');step('y');
  assert.deepEqual(value(),[]);
  pageEdits.set(0,{text:'更新的文字'});
  step('z');assert.deepEqual(value(),[[0,'更新的文字']]);
  assert.equal(notices.length,1);
});
test('history cost is measured in UTF-8 and never emits part of an action',()=>{
  const {recorder,pageChanged}=fixture();
  function record(before,after){
    pageChanged[0]({changes:[{page:5,before,after}],typing:false});
  }
  record('x','🌕'.repeat(600000));
  record('旧','新');
  const request=recorder.pendingHistory().history;
  assert.equal(request.length,1);
  assert.equal(request[0][0].original,'新');
  assert.equal(request[0][0].text,'旧');
  for(let i=0;i<21;i++)record(''+i,''+(i+1));
  const latest=recorder.pendingHistory().history;
  assert.equal(latest.length,12);
  assert.equal(latest[0][0].original,'21');
  assert.equal(latest[11][0].text,'9');
});
test('inconsistent page identity cannot install half of a history',()=>{
  const {recorder,step,value,jumps}=fixture();
  recorder.restoreHistory([[saved(4,'甲','乙')],[saved(4,'丙','丁')]]);
  step('z');assert.deepEqual(value(),[]);assert.deepEqual(jumps,[]);
});

test('future checkpoints remain independent and are discarded by a new branch',()=>{
  const {recorder,step,value,notices,pageChanged}=fixture();
  const base='开头',a=saved(0,base,'开头🌿'),b=saved(37,'末','尾');
  recorder.restoreHistory([[saved(0,base,'初稿')]]);
  recorder.restoreHistory([[a],[a,b],[b]],true);
  assert.deepEqual(JSON.parse(JSON.stringify(recorder.pendingHistory())),{
    history:[[{page:0,original:base,text:'初稿'}]],
    redo:[[{page:0,original:base,text:'开头🌿'}],[{page:37,original:'末',text:'尾'}],
      [{page:0,original:'开头🌿',text:base}]]
  });
  step('z');assert.deepEqual(value(),[[0,'初稿']]);
  step('y');assert.deepEqual(value(),[]);
  step('y');assert.deepEqual(value(),[[0,a.text]]);
  step('y');assert.deepEqual(value(),[[0,a.text],[37,b.text]]);
  step('y');assert.deepEqual(value(),[[37,b.text]]);
  step('z');assert.deepEqual(value(),[[0,a.text],[37,b.text]]);
  assert.deepEqual(notices,[]);
  pageChanged[0]({changes:[{page:5,before:'旧',after:'新'}]});
  assert.equal(recorder.pendingHistory().redo,undefined);
});
test('nearby actions on both sides share a twelve-step budget',()=>{
  const {recorder}=fixture();
  for(const forward of [false,true])
    recorder.restoreHistory(Array.from({length:12},(_,i)=>[saved(0,'x',String(i))]),forward);
  const {history,redo}=recorder.pendingHistory();
  assert.equal(history.length,6);assert.equal(redo.length,6);
});

test('a verified focus anchor keeps the caret even when only the next page differs',()=>{
  const original=fixture(),job={};
  const span=offset=>({start:{page:6,offset},end:{page:6,offset}});
  original.pageChanged[0]({changes:[{page:6,before:'xxxx',after:'xxxxxx'}],
    selection:{before:span(1),after:span(3)}});
  const packet=original.recorder.pendingHistory(job);
  assert.equal(JSON.stringify(packet).includes('offset'),false);
  const anchor={page:7,text:'甲\r\nxxxx',from:6,offset:2};
  const history=[[saved(8,'xxxx','xx')]];
  const back=fixture();
  back.recorder.restoreHistory(history,false,job.spans.undo,anchor);
  back.step('z');back.step('y');
  assert.deepEqual(back.jumps.map(p=>[p.page,p.offset]),[[7,3],[7,5]]);
  // Save on the earlier side of the same action, then redo and undo.
  const ahead=fixture();
  ahead.recorder.restoreHistory([[saved(8,'xx','xxxx')]],true,job.spans.undo,anchor);
  ahead.step('y');ahead.step('z');
  assert.deepEqual(ahead.jumps.map(p=>[p.page,p.offset]),[[7,5],[7,3]]);
  for(const other of [undefined,{...anchor,from:5},{...anchor,text:'甲\r\nyxxx'},
    {...anchor,offset:-1},{...anchor,offset:8},{...anchor,page:6}]){
    const wrong=fixture();
    wrong.recorder.restoreHistory(history,false,job.spans.undo,other);
    wrong.step('z');
    assert.deepEqual(wrong.jumps.map(p=>[p.page,p.offset]),[[8,2]]);
    assert.deepEqual(wrong.value(),[[8,'xx']]);
  }
});

test('remote selection follows a verified replacement after pages merge, without leaking IPC metadata',()=>{
  const original=fixture(),job={};
  original.pageChanged[0]({changes:[
    {page:3,before:'前🌕\r\n',after:'前字'},
    {page:4,before:'甲尾',after:'尾'}],
    selection:{before:{remote:true,direction:'backward',start:{page:3,offset:1},end:{page:4,offset:1}}}});
  const packet=original.recorder.pendingHistory(job);
  assert.deepEqual(Object.keys(packet),['history','redo']);
  assert.equal(JSON.stringify(packet).includes('backward'),false);
  const restored=fixture();
  restored.recorder.restoreHistory([[saved(0,'\ufeff新前字尾','\ufeff新前🌕\r\n甲尾')]],false,job.spans.undo);
  restored.step('z');
  assert.deepEqual(restored.value(),[[0,'\ufeff新前🌕\r\n甲尾']]);
  assert.deepEqual(JSON.parse(JSON.stringify(restored.spans)),[
    {start:{page:0,offset:2},end:{page:0,offset:6},direction:'backward',remote:true}]);
  restored.step('y');
  assert.deepEqual(restored.value(),[]);
  for(const [raw,edit] of [['前🌕\n甲尾🌕\n甲','前字尾🌕\n甲'],['前🌕\n甲尾','前另尾']]){
    const wrong=fixture();
    wrong.recorder.restoreHistory([[saved(0,edit,raw)]],false,job.spans.undo);
    wrong.step('z');
    assert.deepEqual(wrong.value(),[[0,raw]]);
    assert.deepEqual(wrong.spans,[]);
    assert.equal(wrong.jumps.length,1);
  }
});

test('a verified remote replacement keeps its caret after a new seam on redo',()=>{
  const original=fixture(),job={};
  const cursor={page:3,offset:4};
  original.pageChanged[0]({changes:[{page:3,before:'左旧',after:'左汉🌱'},
    {page:4,before:'段右',after:'右'}],
    selection:{before:{remote:true,direction:'backward',start:{page:3,offset:1},end:{page:4,offset:1}},
      after:{start:cursor,end:cursor}}});
  original.recorder.pendingHistory(job);
  const restored=fixture();
  restored.recorder.restoreHistory([[saved(15,'左汉','左旧'),saved(16,'🌱右','段右')]],false,job.spans.undo);
  restored.step('z');restored.step('y');
  assert.deepEqual(JSON.parse(JSON.stringify(restored.spans)),[
    {remote:true,direction:'backward',start:{page:15,offset:1},end:{page:16,offset:1}}]);
  assert.deepEqual(restored.jumps.map(p=>[p.page,p.offset]),[[16,2]]);
});

test('repeated cross-page text uses the post-edit focus page, without guessing across gaps',()=>{
  const original=fixture(),job={};
  const cursor={page:2,offset:0};
  original.pageChanged[0]({changes:[{page:1,before:'xxxx',after:'xxx'},
    {page:2,before:'xxxx',after:'xx'}],
    selection:{before:{remote:true,direction:'backward',start:{page:1,offset:3},end:{page:2,offset:2}},
      after:{start:cursor,end:cursor}}});
  original.recorder.pendingHistory(job);
  const anchor={from:2,page:5,offset:3,text:'xxxx'};
  const a=saved(5,'xxxx','xxxxxxxx'),b=saved(6,'xxxx','x');
  const restored=fixture();
  restored.recorder.restoreHistory([[a,b]],false,job.spans.undo,anchor);
  restored.step('z');restored.step('y');
  assert.deepEqual(JSON.parse(JSON.stringify(restored.spans)),[
    {remote:true,direction:'backward',start:{page:5,offset:3},end:{page:5,offset:6}}]);
  assert.deepEqual(restored.jumps.map(p=>[p.page,p.offset]),[[5,3]]);
  for(const [focus,entries] of [[null,[a,b]],[{...anchor,text:'qxxx'},[a,b]],
    [{...anchor,offset:2},[a,b]],[anchor,[a,{...b,page:7}]],[anchor,[{...a,text:'xxxxxxxy'},b]]]){
    const wrong=fixture();
    wrong.recorder.restoreHistory([entries],false,job.spans.undo,focus);
    wrong.step('z');assert.deepEqual(wrong.spans,[]);
  }
});

test('a second save can move the entire previous diff past the page containing its caret',()=>{
  const span=offset=>({start:{page:2,offset},end:{page:2,offset}});
  const older={changes:[{page:3,before:'xx',after:'xxxx'}],selection:{before:span(1),after:span(3)}};
  const newer={changes:[{page:2,before:'xxxx',after:'xxx甲x'}],selection:{before:span(3),after:span(4)}};
  const anchor={from:2,page:2,offset:0,text:'xxx甲'};
  const first=saved(2,'xxx甲','xxxx');
  const history=[[first,saved(3,'xxxx','xxx')],
    [first,saved(3,'xxxx','xx'),saved(4,'xxxx','xxx')]];
  for(const [prior,want] of [[newer,[2,1]],[undefined,[3,2]],
    [{...newer,changes:[{...newer.changes[0],before:'xxyx'}]},[3,2]]]){
    const restored=fixture();
    restored.recorder.restoreHistory(history,false,[prior,older],anchor);
    restored.step('z');restored.step('z');
    assert.deepEqual(restored.jumps.map(p=>[p.page,p.offset]).at(-1),want);
  }
});

test('queued input consumes explicit undo only and leaves both history stacks intact',()=>{
  const {recorder,step,streamInput,events,value}=fixture();
  recorder.restoreHistory([[saved(0,'今','昨')]]);
  recorder.restoreHistory([[saved(0,'今','明')]],true);
  const before=JSON.stringify(recorder.pendingHistory());
  streamInput.pending=true;
  assert.equal(step('z',{altKey:true}),false);
  assert.equal(step('z',{shiftKey:true}),true);
  assert.equal(step('y'),true);
  assert.equal(streamInput.pending,true);
  assert.deepEqual(events,['hold','hold']);
  assert.equal(step('z'),true);
  assert.equal(streamInput.pending,false);
  assert.deepEqual(events,['hold','hold','cancel']);
  assert.deepEqual(value(),[]);
  assert.equal(JSON.stringify(recorder.pendingHistory()),before);
  step('z');assert.deepEqual(value(),[[0,'昨']]);
  step('y');step('y');assert.deepEqual(value(),[[0,'明']]);
});

test('wide history requires an exact committed snapshot and verified native boundaries',()=>{
  const changes=Array.from({length:40},(_,page)=>({...saved(page,'a','b'),before:'a',after:'b'}));
  const prior=fixture();
  prior.pageChanged[0]({changes,from:{page:5,offset:0},to:{page:5,offset:1},typing:false});
  const snapshot=new Map(changes.map(c=>[c.page,c]));
  const job={snapshot};
  assert.equal(prior.recorder.pendingHistory(job).history.length,0);
  const stable={stablePages:true,patches:[]};
  for(const [live,last] of [[{},{}],[{...stable,stablePages:false},{}],[stable,{original:'X'}],
    [stable,{text:'C'}],[stable,{next:0}],[stable,null],[{...stable,history:[[]]},{}]]){
    const blocked=fixture(),copy=new Map(snapshot);
    if(last)copy.set(39,{...copy.get(39),...last});else copy.delete(39);
    blocked.recorder.restoreWide({...job,snapshot:copy},live);
    blocked.step('z');assert.deepEqual(blocked.value(),[]);
  }
  const bound=fixture();
  bound.recorder.restoreWide(job,stable);
  bound.step('z');
  assert.equal(bound.value().length,40);
  for(const row of bound.pageEdits.values())assert.deepEqual([row.original,row.text],['b','a']);
  const follow={snapshot:new Map(bound.pageEdits)};
  bound.recorder.pendingHistory(follow);
  const savedAgain=fixture();
  savedAgain.recorder.restoreWide(follow,stable);
  savedAgain.step('y');assert.equal(savedAgain.value().length,40);
  savedAgain.step('z');assert.deepEqual(savedAgain.value(),[]);
  for(const [job,live] of [[{...follow,branched:true},stable],[follow,{...stable,patches:[{}]}]]){
    const blocked=fixture();blocked.recorder.restoreWide(job,live);
    blocked.step('y');assert.deepEqual(blocked.value(),[]);
  }
  bound.step('y');assert.deepEqual(bound.value(),[]);
});

test('Mac list selection survives a changed page boundary without a focus anchor',async()=>{
  const before='abc\r\n- 甲🌕\r\n- 甲🌕\r\n  sunrise\r\n  - 子\r\n尾xyz';
  const after=before.replace('- 甲🌕\r\n  sunrise\r\n  - 子','  - 甲🌕\r\n    sunrise\r\n    - 子');
  const range=text=>{
    const offset=text.replaceAll('\r\n','\n').indexOf('sunrise');
    return {start:{page:8,offset},end:{page:8,offset:offset+7},direction:'backward'};
  };
  const action={changes:[{page:8,before,after}],selection:{before:range(before),after:range(after)}};
  const shorten=t=>t.slice(1,-2);
  const older=shorten(before),newer=shorten(after);
  for(const ahead of [false,true]){
    const f=fixture(true);
    f.recorder.restoreHistory([[ahead?saved(10,older,newer):saved(10,newer,older)]],ahead,[action]);
    f.step(ahead?'y':'z');await Promise.resolve();
    f.step(ahead?'z':'y');await Promise.resolve();
    const offsets=(ahead?[newer,older]:[older,newer]).map(t=>range(t).start.offset);
    assert.deepEqual(f.ranges.map(row=>row.map(p=>[p.page,p.offset])),offsets.map(n=>[[10,n],[10,n+7]]));
    assert.deepEqual(f.directions,['backward','backward']);
  }
  // A different word, malformed endpoints, unrelated changes and ambiguous
  // repeated text must fall back to a single caret. No source is rewritten.
  const mismatched={...action,selection:{...action.selection,before:{
    ...range(before),end:{page:8,offset:before.length+9}}}};
  for(const [item,a,b] of [[action,older.replace('sunrise','sunrize'),newer.replace('sunrise','sunrize')],
    [action,older,newer.replace('子','改')],[mismatched,older,newer],[action,'xxx','xxxxx']]){
    const f=fixture(true);
    f.recorder.restoreHistory([[saved(10,b,a)]],false,[item]);
    f.step('z');assert.equal(f.ranges[0][1],undefined);
    assert.deepEqual(f.value(),[[10,a]]);
  }
});

test('Mac projected selections cross a new seam but cannot jump a missing page or split an emoji',async()=>{
  const old='left-甲🌿乙-right',next='left-**甲🌿乙**-right';
  const span=(a,b)=>({start:{page:1,offset:a},end:{page:1,offset:b},direction:'forward'});
  const action={changes:[{page:1,before:old,after:next}],selection:{before:span(5,9),after:span(7,11)}};
  const a=saved(5,'ft-**甲','ft-甲'),b=saved(6,'🌿乙**-ri','🌿乙-ri');
  const f=fixture(true);
  f.recorder.restoreHistory([[a,b]],false,[action]);
  f.step('z');await Promise.resolve();f.step('y');await Promise.resolve();
  assert.deepEqual(f.ranges.map(p=>p.map(t=>[t.page,t.offset])),[[[5,3],[6,3]],[[5,5],[6,3]]]);
  const bad={...action,selection:{...action.selection,before:span(7,9)}};
  for(const [item,pages] of [[bad,[a,b]],[action,[a,{...b,page:7}]]]){
    const other=fixture(true);other.recorder.restoreHistory([pages],false,[item]);
    other.step('z');assert.equal(other.ranges[0][1],undefined);
  }
});

test('Mac late Backspace, Delete and selection restore the right side of a saved link edit',async()=>{
  const before='abc\r\n🌅 [sunrise]()尾',after=before.replace('sunrise','sunise');
  const point=(a,b=a)=>({start:{page:8,offset:a},end:{page:8,offset:b},direction:a===b?'none':'backward'});
  const at=before.replace('\r\n','\n').indexOf('rise');
  for(const [a,b] of [[at+1,at+1],[at,at],[at,at+1]]){
    const source=fixture(true),f=fixture(true);
    const transaction={changes:[{page:8,before,after}],selection:{before:point(a,b),after:point(at)}};
    source.pageChanged[0](transaction);
    const patch=saved(8,before,after);
    const action=source.recorder.lateEdit([patch]);
    assert.equal(action,transaction);
    // The native writer moved the prefix of the old page into its neighbour.
    const projected=saved(12,before.slice(2),after.slice(2));
    f.pageEdits.set(12,projected);
    f.recorder.rebase([projected],12,null,null,null,null,action);
    f.step('z');await Promise.resolve();assert.deepEqual(f.value(),[]);
    f.step('y');await Promise.resolve();assert.deepEqual(f.value(),[[12,after.slice(2)]]);
    assert.deepEqual(f.ranges.map(row=>row.map(p=>[p.page,p.offset])),
      [[[12,a-2],[12,b-2]],[[12,at-2],[12,at-2]]]);
    assert.equal(f.directions[0],a===b?'none':'backward');
  }
});
test('never borrow the last caret for a combined, stale, remote or mismatched late edit',()=>{
  const before='甲abc乙',after='甲ac乙',patch=saved(3,before,after);
  const p={page:3,offset:2},span={start:p,end:p};
  const first=fixture(true);
  const action={changes:[{page:3,before,after}],selection:{before:span,after:span}};
  first.pageChanged[0](action);
  for(const changes of [[],[patch,patch],[{...patch,page:4}],[{...patch,original:before+'x'}],[{...patch,text:after+'x'}]])
    assert.equal(first.recorder.lateEdit(changes),undefined);
  for(const selection of [undefined,{before:span},{before:{...span,remote:true},after:span}]){
    const other=fixture(true);other.pageChanged[0]({...action,selection});
    assert.equal(other.recorder.lateEdit([patch]),undefined);
  }
  const f=fixture(true),wrong=saved(9,'乙abc甲','乙ac甲');
  f.pageEdits.set(9,wrong);f.recorder.rebase([wrong],9,null,null,null,null,action);
  f.step('z');assert.equal(f.ranges[0][1],undefined);
  assert.deepEqual(f.value(),[]);
});
