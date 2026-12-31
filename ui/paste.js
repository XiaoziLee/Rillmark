// Parse into an inert template. Keep text and a short element allowlist,
// never attach clipboard nodes, stylesheets or image URLs to this page.
function pasteTree(html){
  if(html.length>2*1024*1024)throw Error('剪贴板过大');
  const template=document.createElement('template');
  template.innerHTML=html;
  let count=0;
  function walk(node,depth=0){
    if(depth>32||++count>25000)throw Error('剪贴板结构过于复杂');
    if(node.nodeType===3)return {tag:'#',value:node.data};
    if(node.nodeType!==1||node.namespaceURI!=='http://www.w3.org/1999/xhtml')return;
    const tag=node.localName;
    if(['script','style','template','iframe','object','link','meta','base','noscript','form','audio','video'].includes(tag)||node.hidden)return;
    if(tag==='pre'||tag==='code')return {tag,value:node.textContent};
    if(tag==='img')return {tag,value:node.getAttribute('alt')||''};
    if(tag==='table'){
      if(node.querySelector('table,[colspan]:not([colspan="1"]),[rowspan]:not([rowspan="1"])'))throw Error('复杂表格使用纯文本');
      const rows=Array.from(node.rows);
      const width=rows.reduce((n,row)=>Math.max(n,row.cells.length),0);
      if(!width||width*rows.length>5000)throw Error('超大表格使用纯文本');
      return {tag,children:rows.map(row=>({tag:'tr',children:Array.from(row.cells,cell=>walk(cell,depth+2))}))};
    }
    const children=Array.from(node.childNodes,child=>walk(child,depth+1)).filter(Boolean);
    if(tag==='td'||tag==='th')return {tag,value:node.style.textAlign||node.getAttribute('align')||'',children};
    if(tag==='a')return {tag,value:node.getAttribute('href')||'',children};
    if(tag==='ol')return {tag,value:node.getAttribute('start')||'1',children};
    return {tag,children};
  }
  return JSON.stringify(Array.from(template.content.childNodes,n=>walk(n)).filter(Boolean));
}
// Use the same bounded converter regardless of how many physical input
// fields the selection spans. A plain-text fallback must never be lost.
function richPasteEdit(clip,text='',start=0,end=0){
  if(clip.files.length||clip.types.includes('text/markdown'))return;
  try{
    const html=clip.getData('text/html');
    if(!html||!/<(p|h[1-6]|ul|ol|li|strong|em|s|strike|del|i|b|code|blockquote|pre|a|br|table)\b/i.test(html))return;
    return call({op:'edit',action:'pasteHtml',text,start,end,value:pasteTree(html)});
  }catch{/* Unsupported or oversized content stays plain. */}
}
// A suffix glued to a table's last pipe can become a hidden extra cell.
// Only make a paragraph for it after a verified, complete Markdown block.
// Source mode and explicit plain paste keep their literal splice.
function separatePasteSuffix(field,start,end,value){
  if(end===field.value.length||field.value[end]==='\n'||value.endsWith('\n\n')||
     start+value.length>65536||!/[|$\x60~\\]/.test(value))return value;
  const text=field.value.slice(0,start)+value;
  const last=call({op:'render',text,inline:state.inline,tags:equationTags}).at(-1);
  const lf=value.endsWith('\n');
  if(!last||last.start<start||last.end<text.length-Number(lf))return value;
  const source=text.slice(last.start,last.end);
  if(last.kind==='table'||last.kind==='math'&&equationBounds(source)||last.kind==='code'&&completeFence(source))
    return value+(lf?'\n':'\n\n');
  return value;
}
// A textarea can only restyle its own block. Reparse a multiline splice
// before the next keystroke so the caret belongs to its final paragraph.
function pasteMacBlocks(e,clip,start,end){
  const {field,block}=active;
  if(!desktop||window.__rillMac!==true||!e.cancelable||switching||field.disabled||field.readOnly||
     active.gridGap||active.cell||active.draftStyle||active.inlineEquation||block.macRange||
     streamSelection.current||sourceFragment(block)||!['paragraph','heading','quote','list'].includes(block.kind)||
     clip.files.length||field.value!==state.text.slice(active.start,active.end))return;
  const raw=clip.getData('text/markdown')||clip.getData('text/plain');
  if(!/[\r\n]/.test(raw))return;
  let text=raw.replace(/\r\n?/g,'\n');
  const layout=macBlocks.describe(field.value,block);
  if(layout?.tag==='ol'||layout?.tag==='ul'){
    const row=layout.rows.find(row=>row.body<=start&&end<=row.end);
    if(!row||row.continuation||row.compact)return;
    return lineEndings.insert(active.start+start,()=>macLists.change(e,'macListPaste','',text));
  }
  if(layout?.tag==='blockquote'){
    const row=layout.rows.find(row=>row.body<=start&&end<=row.end);
    if(!row||row.list||row.listGap)return;
    text=call({op:'macQuotePaste',text:field.value,start,end,value:text});
    if(text==null)return;
  }else if(block.kind==='quote'||block.kind==='list')return;
  else text=separatePasteSuffix(field,start,end,text);
  if(field.maxLength>=0&&field.value.length-end+start+text.length>field.maxLength)return;
  const from=active.start+start,to=active.start+end;
  const macEdge=end===field.value.length&&(to===state.text.length||state.text[to]==='\n')?'paste':undefined;
  // A single final LF terminates the last line. Keep it in the document
  // while locating the final editable content, including on redo.
  const terminal=macEdge&&text.length>1&&text.endsWith('\n')&&!text.endsWith('\n\n');
  const at=from+text.length-(terminal?1:0);
  e.preventDefault();
  editCommands.record([from,to,field.selectionDirection],[at,at,'none',null,macEdge],()=>replaceRange(from,to,text));
  draw(at,at,{macEdge});
}
// A remote selection handles paste at its own input and stops propagation.
// Consume a plain-paste gesture during capture, once for this exact event.
const plainPasteEvents=new WeakSet();
(()=>{
  let plainUntil=0,plainTarget;
  document.addEventListener('keydown',e=>{
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='v'){
      plainUntil=e.shiftKey?performance.now()+1500:0;
      plainTarget=e.shiftKey?e.target:null;
    }
  },true);
  document.addEventListener('paste',e=>{
    if(e.target===plainTarget&&plainUntil>performance.now())plainPasteEvents.add(e);
    plainUntil=0;plainTarget=null;
  },true);
  document.addEventListener('paste',e=>{
    const field=active?.field,clip=e.clipboardData;
    const simple=plainPasteEvents.has(e);
    if(!clip||!field||e.target!==field||state.raw||state.readOnly||pageBusy||composing||
      e.defaultPrevented||simple||
      ['math','code','metadata','html'].includes(active.block.kind))return;
    const [start,end]=selection();
    const edit=richPasteEdit(clip,field.value,start,end);
    if(!edit)return pasteMacBlocks(e,clip,start,end);
    const at=active.start+edit.end;
    e.preventDefault();
    const merged=macRanges.joinedQuote(active.block?.macRange,start,end,edit.text,edit.end);
    if(merged!=null){
      const before=[active.start+start,active.start+end,field.selectionDirection];
      editCommands.record(before,[at,at,'none'],()=>lineEndings.join(()=>replaceActive(merged)));
    }else replaceActive(edit.text);
    draw(at);
  });
})();
