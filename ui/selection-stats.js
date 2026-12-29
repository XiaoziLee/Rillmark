// Share the compiled Rust module, never the editor's mutable memory.
// Large ranges get one cancellable worker, released on every completion.
const selectedStats=(()=>{
  let worker,timer,serial=0,snapshot,result,scriptURL;
  // WebKit may fetch the script after the Worker constructor has returned,
  // even if another selection has already cancelled that worker. Share one
  // immutable program URL until this document closes. No user text is in it.
  function programURL(){
    if(scriptURL)return scriptURL;
    const program="'use strict';\n"+connect.toString()+
      "\nself.onmessage=({data:{module,text}})=>{const core=new WebAssembly.Instance(module);"+
      "self.postMessage(connect(core.exports)({op:'stats',text}))};";
    scriptURL=URL.createObjectURL(new Blob([program],{type:'text/javascript'}));
    return scriptURL;
  }
  function stop(){
    serial++;
    clearTimeout(timer);
    worker?.terminate();worker=null;
  }
  function read(text,receive){
    if(snapshot===text){
      if(result)receive(result);
      return;
    }
    stop();snapshot=text;result=null;
    if(!text)return;
    const ticket=serial;
    function settle(data){
      if(ticket!==serial)return;
      stop();
      result=data;
      receive(data);
    }
    timer=setTimeout(()=>{
      if(ticket!==serial)return;
      if(text.length<=64000)return settle(call({op:'stats',text}));
      try{
        worker=new Worker(programURL());
        worker.onmessage=event=>settle(event.data);
        worker.onerror=e=>{e.preventDefault();settle({error:'无法在后台统计选区'})};
        worker.postMessage({module:editorModule,text});
        timer=setTimeout(()=>settle({error:'选区统计超时'}),8000);
      }catch{
        settle({error:'当前窗口不支持后台统计选区'});
      }
    },140);
  }
  function selection(){
    const span=streamSelection.current;
    if(span)return span.preview?null:span.data?.text||null;
    const field=active?.field;
    if(field&&field===document.activeElement&&field.selectionStart!==field.selectionEnd)
      return field.value.slice(field.selectionStart,field.selectionEnd);
    const s=getSelection();
    if(!s?.rangeCount||s.isCollapsed||!paper.contains(s.anchorNode)||!paper.contains(s.focusNode))return null;
    const range=s.getRangeAt(0);
    const point=(node,i)=>{
      const block=blocks.find(b=>b.node?.contains(node));
      if(!block||block===active?.block||node.nodeType!==Node.TEXT_NODE||
          !['paragraph','heading','list','quote'].includes(block.kind))return;
      return sourceOffset(block,node,i);
    };
    const a=point(range.startContainer,range.startOffset),b=point(range.endContainer,range.endOffset);
    return a!=null&&b!=null&&a<b?state.text.slice(a,b):s.toString();
  }
  return {read,selection};
})();
