// Isolate the test clipboard from the desktop. The caller can check that
// a command left the native paste path alone without sending extra input.
export function pasteText(p,text,format='text/plain'){
  return p.evaluate(({text,format})=>{
    const e=new ClipboardEvent('paste',{clipboardData:new DataTransfer(),bubbles:true,cancelable:true});
    e.clipboardData.setData(format,text);
    if(!e.clipboardData.getData(format))throw Error('Test clipboard discarded the supplied text');
    return !active.field.dispatchEvent(e);
  },{text,format});
}
