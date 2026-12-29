// Chromium can expand a single multiline insertion into thousands of native
// input events, each with the same final textarea value. Preserve the live
// field, notify its listeners once and record a distinct undoable insertion.
const bulkTextEvents=new WeakSet();
paper.addEventListener('beforeinput',e=>{
  const field=active?.field;
  if(!field||e.target!==field||e.defaultPrevented||!e.cancelable||composing||e.isComposing||
     state.readOnly||pageBusy||switching||field.disabled||field.readOnly||
     !['insertText','insertFromPaste'].includes(e.inputType))return;
  const raw=e.data;
  // WebKit can deliver literal CR and CRLF to the textarea for even
  // very short insertText events. The editor and its selection offsets
  // always use LF. Only the serializer may restore disk separators.
  if(!raw||!raw.includes('\r')&&(raw.length<256||!raw.includes('\n')))return;
  const text=raw.replace(/\r\n?/g,'\n');
  const start=field.selectionStart,end=field.selectionEnd;
  if(field.maxLength>=0&&field.value.length-end+start+text.length>field.maxLength)return;
  const before=[active.start+start,active.start+end,field.selectionDirection];
  const to=active.start+start+text.length;
  e.preventDefault();
  editCommands.record(before,[to,to,'none'],()=>{
    field.setRangeText(text,start,end,'end');
    const input=new InputEvent('input',{bubbles:true,data:text,inputType:e.inputType});
    bulkTextEvents.add(input);
    field.dispatchEvent(input);
  });
});
