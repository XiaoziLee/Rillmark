// A front-matter edit is local to the beginning. Avoid reading the intervening
// pages or converting the entire file into the active textarea.
async function openFrontMatter(){
  const blocked=()=>state.readOnly||switching||pageBusy||composing||streamSelection.current||
    document.querySelector('dialog[open],#find-panel,#page-search');
  if(blocked())return;
  const field=active?.field,direction=field?.selectionDirection??'none';
  const [a,b]=field?selection().map(i=>active.start+i):Array(2).fill(active?.start??state.caret);
  let before=[a,b,direction],source=state.text,last=true,records;
  const point={page:0,offset:0};
  try{
    if(state.large){
      const store=flow.store,owner=active,doc=fileInfo,raw=state.raw;
      before={start:flow.cursor(),end:flow.cursor(true),direction};
      const [first,count]=streamWindow.range(0,store.total);
      records=await streamWindow.fetch(store,first,count);
      if(blocked()||store!==flow.store||doc!==fileInfo||owner!==active||raw!==state.raw||state.text!==source||
          field&&(active.start+field.selectionStart!==a||active.start+field.selectionEnd!==b))return;
      source=records.map(({page,text})=>pagePlain(pageEdits.get(page)?.text??text,page)).join('');
      last=count===store.total;
    }
    let cap=32768;
    if(/[\udc00-\udfff]/.test(source.charAt(cap)))cap--;
    const plan=call({op:'frontMatterPlan',text:source.slice(0,cap),last:last&&source.length<=cap});
    if(records)flow.afterSpan(point,records,false);
    const {at,caret,insert}=plan;
    if(insert)editCommands.record(before,[caret,caret,'none'],()=>replaceRange(at,at,insert));
    draw(caret);
    scrollPane.scrollTop=0;
  }catch(error){notify(error.message)}
}
