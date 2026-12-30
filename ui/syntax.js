// Options live in the renderer. Toggling them never rewrites a source token.
const syntaxFeatures={};
if(globalThis.__rillMac===true&&globalThis.ipc?.postMessage)syntaxFeatures.writingTitles=true;
function hasSmartPunctuation(text){
  return syntaxFeatures.smart&&/["']|--|\.\.\./.test(text);
}
function syntaxPanel(panel){
  const sync=syntaxSync(panel);
  const row=document.createElement('section');
  row.className='theme-options';
  row.setAttribute('role','group');row.setAttribute('aria-label','Markdown 扩展');
  const title=document.createElement('span');title.textContent='Markdown 扩展';row.append(title);
  const space=document.createElement('section');
  space.className='theme-options';space.setAttribute('role','group');
  space.setAttribute('aria-label','空格和换行');
  space.innerHTML='<span>空格和换行</span>';
  for(const [key,label,hint,initial=false] of [
    ['foldBreaks','编辑时合并单换行','将普通段落的单换行显示为空格，保留行尾双空格和 br 换行'],
    ['preserveSpaces','编辑时保留连续空格','排版时保留正文中相邻的半角空格'],
    ['exportFoldBreaks','导出时合并单换行','用于 HTML、打印和图片导出'],
    ['exportPreserveSpaces','导出时保留连续空格','用于 HTML、打印和图片导出'],
    ['looseLists','宽松列表缩进','编号列表的下级条目可缩进两个空格，Tab 也使用两格'],
    ['superscript','上标','x^2^'],
    ['subscript','下标','H~2~O'],
    ['highlight','高亮','==重点=='],
    ['emoji','表情别名','将 :smile: 等别名显示为表情，保留 Markdown 原文',true],
    ['emojiCompletion','表情补全','输入 :smi 后用方向键选取，按 Tab 或回车补全别名',true],
    ['monoEmoji','单色表情','以灰度显示排版正文及补全列表中的表情。源码、代码和导出保留原样'],
    ['legacy','行内公式兼容','需先开启行内公式。允许 $ x $ 和 $x$2，部分价格可能被排版为数学内容'],
    ['physics','物理公式','启用 \\dv{y}{t}、\\pdv[2]{f}{x}、\\pdv{f}{x}{y}、\\ket{a}、\\norm{v} 等命令'],
    ['smart','排版标点','仅在排版时转换英文引号、双连字符与省略号，保留源码'],
    ['smartTyping','输入标点','键入时直接替换文稿中的英文引号、双连字符和省略号'],
    ['alerts','提示块','> [!NOTE]、[!TIP]、[!IMPORTANT]、[!WARNING]、[!CAUTION]',true]
  ]){
    const choice=document.createElement('button');
    choice.type='button';choice.id='syntax-'+key;choice.textContent=label;choice.title=hint;
    sync.register(key,label,initial,choice);
    choice.onclick=()=>{
      if(composing||pageBusy)return;
      sync.toggle(key);
      if(key==='monoEmoji')return monoEmoji.refresh();
      if(key.startsWith('export'))return;
      if(key==='looseLists'||key==='legacy'||key==='foldBreaks'||key==='physics')clearMathCache();
      if(state.raw)return;
      if(active?.field){
        const [a,b]=selection(),direction=active.field.selectionDirection;
        draw(active.start+a,active.start+b,{still:true,keepRange:true,direction});
        editCommands.orient(direction);
        choice.focus({preventScroll:true});
      }else if(!active)draw();
    };
    (['foldBreaks','preserveSpaces','exportFoldBreaks','exportPreserveSpaces'].includes(key)?space:row).append(choice);
  }
  panel.append(row,space);
  monoEmoji.refresh();
  enableImageCopies(panel);
}
