// Chromium runs through its actual IME protocol. Playwright has no equivalent
// for Firefox or WebKit. Exercise the DOM composition contract on those two
// engines without claiming the operating system candidate window was tested.
export async function startPreedit(page){
  if(page.context().browser().browserType().name()==='chromium'){
    const client=await page.context().newCDPSession(page);
    return {
      compose:text=>client.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length}),
      commit:text=>client.send('Input.insertText',{text})
    };
  }
  const pending=await page.evaluateHandle(()=>({}));
  const update=(text,finish)=>pending.evaluate((range,{text,finish})=>{
    const field=document.activeElement;
    if(!(field instanceof HTMLTextAreaElement||field instanceof HTMLInputElement))
      throw Error('Composition needs a focused editor');
    const composition=(name,data)=>field.dispatchEvent(new CompositionEvent(name,{data,bubbles:true}));
    if(!range.field){
      Object.assign(range,{field,start:field.selectionStart,end:field.selectionEnd,
        original:field.value.slice(field.selectionStart,field.selectionEnd)});
      composition('compositionstart','');
    }
    if(range.field!==field)throw Error('Lost composition target');
    composition('compositionupdate',text);
    const data=finish&&!text?range.original:text;
    const opts={data,bubbles:true,inputType:'insertCompositionText',isComposing:true};
    field.dispatchEvent(new InputEvent('beforeinput',opts));
    field.setRangeText(data,range.start,range.end,'end');
    range.end=range.start+data.length;
    field.dispatchEvent(new InputEvent('input',opts));
    if(finish){
      range.field=null;
      composition('compositionend',text);
    }
  },{text,finish});
  return {compose:text=>update(text,!text),commit:text=>update(text,true)};
}
