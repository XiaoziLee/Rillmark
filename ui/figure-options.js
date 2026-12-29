// Only values represented by a control can be passed to the Rust renderer.
// A diagram's own options never become the writer's saved preferences.
const diagramPreferences=(()=>{
  const fields=[
    ['theme','图表配色',[['auto','跟随阅读主题'],['default','默认 · Default'],['base','暖纸 · Base'],
      ['forest','森林 · Forest'],['neutral','灰阶 · Neutral'],['dark','深色 · Dark'],['night','夜色 · Night']]],
    ['align','图表位置',[['center','居中'],['left','靠左'],['right','靠右']]],
    ['font','文字',[['system','系统默认'],['serif','衬线'],['mono','等宽']]],
    ['curve','流程图连线',[['natural','平滑'],['linear','直线'],['basis','样条'],['step','阶梯']]],
    ['sequenceNumbers','时序图编号',[[false,'按源码'],[true,'自动编号']]],
    ['ganttLeftPadding','甘特图左边距',[[null,'默认 · 246 px'],[75,'75 px'],[150,'150 px'],[200,'200 px'],[300,'300 px'],[400,'400 px']]],
    ['sequenceTheme','旧版时序图',[['simple','简洁'],['hand','手绘']]]
  ];
  const key='rillmark.diagram-style';
  function validated(input){
    const style={};
    for(const [name,,options] of fields){
      const selected=options.findIndex(([value])=>input?.[name]===value);
      if(selected>0)style[name]=options[selected][0];
    }
    return style;
  }
  let style={};
  try{style=validated(JSON.parse(localStorage.getItem(key)))}catch{}
  function request(){
    return Object.keys(style).length?{diagramStyle:style}:{};
  }
  function render(language,source){
    return call({op:'diagram',value:language,text:source,...request()});
  }
  function open(refresh){
    if(composing||switching||pageBusy||document.querySelector('dialog[open]'))return;
    const field=active?.field===document.activeElement?active.field:null;
    const caret=field?[field.selectionStart,field.selectionEnd,field.selectionDirection]:null;
    const dialog=document.createElement('dialog');
    dialog.id='diagram-options';
    dialog.setAttribute('aria-labelledby','diagram-options-title');
    dialog.innerHTML='<form><h3 id="diagram-options-title">图表设置</h3>'+
      '<p>设置仅保存在本机。「旧版时序图」用于 sequence 围栏。单张 Mermaid 图可在首行覆盖设置，例如 <code>%%{init: {&quot;theme&quot;:&quot;forest&quot;}}%%</code></p>'+
      '<div><button type="reset">恢复默认</button><button type="button">取消</button>'+
      '<button type="submit">应用</button></div></form>';
    const form=dialog.querySelector('form');
    for(const [name,caption,options] of fields){
      const label=document.createElement('label');
      label.append(caption);
      const select=document.createElement('select');
      select.name=name;
      for(const [value,text] of options)select.add(new Option(text,String(value)));
      select.value=String(style[name]??options[0][0]);
      label.append(select);
      form.querySelector('p').before(label);
    }
    form.querySelector('[type=button]').onclick=close;
    dialog.oncancel=e=>{e.preventDefault();close()};
    form.onsubmit=e=>{
      e.preventDefault();
      if(!dialog.open||composing||switching||pageBusy)return;
      const values={};
      for(const [name,,options] of fields){
        values[name]=options[form.elements.namedItem(name).selectedIndex]?.[0];
      }
      style=validated(values);
      try{localStorage.setItem(key,JSON.stringify(style))}catch{notify('图表设置仅在本次使用期间有效')}
      refresh();
      close();
    };
    // Native dialog dismissal can collapse a textarea selection before the
    // asynchronous close event. Restore both ends in the same interaction.
    function close(){
      dialog.onclose=null;
      if(dialog.open)dialog.close();
      dialog.remove();
      if(field&&active?.field===field&&field.isConnected){
        field.focus({preventScroll:true});
        field.setSelectionRange(...caret);
        markCaret();
      }
    }
    dialog.onclose=close;
    document.body.append(dialog);
    dialog.showModal();
  }
  return {request,render,open};
})();
