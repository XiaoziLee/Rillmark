// Toolbar choices are local to the window. Only the explicit save action
// updates the defaults read before the next window receives its manuscript.
const mathPreferences=(()=>{
  const storage='rillmark.math.v1';
  const modes=[['none','不编号'],['ams','AMS 编号'],['all','全部编号']];
  function defaults(){
    try{
      const value=JSON.parse(localStorage.getItem(storage));
      if(typeof value?.inline==='boolean'&&modes.some(([key])=>value.tags===key))return value;
    }catch{}
    const mac=desktop&&window.__rillMac===true;
    return {inline:mac,tags:mac?'all':'none'};
  }
  function group(){
    const row=document.createElement('section');
    row.id='math-settings';row.className='theme-options';
    row.innerHTML='<span>公式排版</span><button type="button" id="pref-inline">行内公式</button>'+
      '<select id="pref-tags" aria-label="块公式编号"></select>'+
      '<button type="button" id="pref-math-breaks">块公式按 \\\\ 换行</button>'+
      '<button type="button" id="pref-save-math">设为新窗口默认值</button><span role="status"></span>';
    const [,inline,tags,breaks,save,note]=row.children;
    breaks.title='识别块公式最外层的 \\\\ 和 \\newline，多行共用一个编号。矩阵和对齐环境沿用自身的换行规则';
    inline.title='将 $…$ 和 \\(…\\) 排为行内公式';
    tags.title='块公式的自动编号，保留手写标签';
    for(const [value,label] of modes)tags.add(new Option(label,value));
    function refresh(){
      tags.value=equationTags;
      inline.setAttribute('aria-pressed',String(state.inline));
      breaks.setAttribute('aria-pressed',String(!!syntaxFeatures.mathBreaks));
      const value=defaults();
      note.textContent='新窗口默认'+(value.inline?'启用':'关闭')+'行内公式，块公式'+
        modes.find(([id])=>id===value.tags)[1]+(value.breaks===true?'，按 \\\\ 换行':'')+'。';
    }
    function change(){
      if(composing||pageBusy||switching||active&&!active.field||streamSelection.current||$('#stream-grid-selection')){
        refresh();note.textContent='请先完成当前操作或多段选择。';return;
      }
      const field=active?.field,start=active?.start,[a,b]=selection(),direction=field?.selectionDirection;
      if(this===inline)state.inline=!state.inline;
      else if(this===breaks)syntaxFeatures.mathBreaks=!syntaxFeatures.mathBreaks;
      else equationTags=tags.value;
      $('#inline').setAttribute('aria-pressed',String(state.inline));
      $('#equation-tags').value=equationTags;
      clearMathCache();
      if(!state.raw){
        if(field){
          draw(start+a,start+b,{still:true,keepRange:true,direction});
          editCommands.orient(direction);
        }else draw();
      }
      refresh();this.focus({preventScroll:true});
    }
    inline.onclick=breaks.onclick=tags.onchange=change;
    save.onclick=()=>{
      try{
        localStorage.setItem(storage,JSON.stringify({inline:state.inline,tags:equationTags,...(syntaxFeatures.mathBreaks?{breaks:true}:{})}));
        refresh();note.textContent='已保存。'+note.textContent;
      }catch{note.textContent='无法保存默认值，本窗口设置仍有效。'}
    };
    return {row,refresh};
  }
  return {modes,defaults,group};
})();
hooks.start.push(()=>{
  if(mathPreferences.defaults().breaks===true)syntaxFeatures.mathBreaks=true;
});
