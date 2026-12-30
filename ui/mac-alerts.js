// A GFM alert title is a decoration, never a source text run. Use the
// renderer for its icon and label so reading and editing agree.
const macAlerts=(()=>{
  const titles=new Map();
  function read(source){
    if(!syntaxFeatures.alerts||!source.startsWith('> [!'))return;
    const header=/^> \[!(note|tip|important|warning|caution)\][ \t]*\n(?:>\n)?(?=>)/i.exec(source);
    if(!header)return;
    const kind=header[1].toLowerCase();
    let shell=titles.get(kind);
    if(!shell){
      const [block]=call({op:'render',text:'> [!'+kind.toUpperCase()+']\n> body',inline:false});
      const view=document.createElement('template');
      view.innerHTML=block.html;
      const title=view.content.querySelector('blockquote.markdown-alert > .markdown-alert-title');
      if(!title)return;
      shell=title.parentNode.cloneNode(false);
      shell.append(title);
      titles.set(kind,shell);
    }
    return {shell,from:header[0].length,end:source.indexOf(']')+1};
  }
  // A typed closing bracket can either insert a character or step over
  // a generated closer. Do not expand merely because the text matches
  // while the caret is still inside the brackets.
  function complete(field,before,paired=false){
    if(!desktop||window.__rillMac!==true||!syntaxFeatures.alerts||state.raw||state.readOnly||
       composing||switching||pageBusy||streamSelection.current||active?.field!==field||
       active.inlineEquation||sourceFragment(active.block)||!['paragraph','quote'].includes(active.block.kind))return false;
    const value=field.value,n=value.length,at=paired?n-1:n;
    if(!value.startsWith('> [!')||!value.endsWith(']')||value.includes('\n')||field.selectionStart!==at||field.selectionEnd!==at)return false;
    const {start,end}=active,old=state.text.slice(start,end);
    if(paired?old!==value:old===value||!value.startsWith(old))return false;
    const from=paired?end-1:end;
    if(before&&(before[0]!==from||before[1]!==from))return false;
    if(!read(value+'\n> '))return false;
    const edit=call({op:'macQuoteEnter',text:value,start:n,end:n});
    const to=start+edit.start;
    editCommands.record(before??[from,from,'none'],[to,to,'none'],()=>{
      field.setRangeText(edit.text.slice(n),n,n,'end');
      syncField(false);
    });
    showCaret();
    return true;
  }
  return {read,complete};
})();
