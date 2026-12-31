// The first status update runs before the empty editor can accept input.
// Counts use fixed zh-CN grouping. Avoid starting Intl for plain integers.
function formatDocumentCount(n){
  if(!Number.isSafeInteger(n)||n<0||Object.is(n,-0))return n.toLocaleString('zh-CN');
  const digits=String(n);
  if(digits.length<=3)return digits;
  let i=digits.length%3||3, text=digits.slice(0,i);
  for(;i<digits.length;i+=3)text+=','+digits.slice(i,i+3);
  return text;
}

const documentStats = (() => {
  const box = $('#count'), format = formatDocumentCount;
  const source = () => state.large || state.text.length > 100000;
  let timer, frame, previous, task = 0, fresh=true, measured, size;
  function documentCount(){
    if(measured?.text!==state.text)measured={text:state.text,stats:call({op:'stats',text:state.text})};
    return measured.stats;
  }
  box.tabIndex = 0;
  box.setAttribute('role','button');
  box.setAttribute('aria-haspopup','dialog');
  box.setAttribute('aria-expanded','false');
  box.setAttribute('aria-label','文档统计');
  const panel = document.createElement('div');
  panel.id = 'stats-panel';
  panel.setAttribute('role','dialog');
  panel.setAttribute('aria-label','文档统计');
  const title = document.createElement('strong');
  title.textContent = '文档统计';
  const where = document.createElement('div');
  where.id = 'stats-position';
  const summary = document.createElement('div');
  summary.id = 'stats-summary';
  summary.title='源码字符按 Unicode 标量统计，字素簇把组合重音和家庭表情各计为一个。源码不含文件头 BOM，换行统一计一个，自动折行不计。正文字素簇统计 Markdown 文本和代码，排除换行、格式符及链接目标。字节数包含当前文件的 BOM 和实际换行。';
  const selectionInfo=document.createElement('div');
  selectionInfo.id='selected-count';selectionInfo.hidden=true;
  let selected;
  const action = document.createElement('button');
  action.id = 'stats-scan';
  action.textContent = '统计全文';
  const progress = document.createElement('div');
  progress.setAttribute('role','status');
  const navigation = document.createElement('div');
  navigation.className = 'stats-navigation';
  const input = document.createElement('input');
  input.id = 'line-number';
  input.inputMode = 'numeric';
  input.autocomplete = 'off';
  input.placeholder = '行号';
  input.setAttribute('aria-label','行号');
  const jump = document.createElement('button');
  jump.id = 'go-line';
  jump.textContent = '跳到行';
  const macSelection=()=>desktop&&window.__rillMac===true;
  const jumpLabel=()=>macSelection()?'跳到行 (Ctrl+L)':'跳到行 (⌘L / Ctrl+L)';
  navigation.append(input,jump);
  const closeButton = document.createElement('button');
  closeButton.textContent = '×';
  closeButton.setAttribute('aria-label','关闭文档统计');
  closeButton.className = 'stats-close';
  const preferences = document.createElement('section');
  preferences.className = 'stats-preferences';
  preferences.innerHTML = '<label>常显指标<select id="stats-indicator" aria-label="常显指标"></select></label>'+
    '<label>每分钟阅读字数<input id="stats-speed" type="number" inputmode="numeric" min="1" max="10000" step="1"></label>';
  const metric = preferences.querySelector('select'), speed = preferences.querySelector('input');
  const key = 'rillmark.stats', choices = [
    ['auto','自动'],['words','字数'],['characters','源码字符'],['graphemes','源码字素簇'],['lines','行数'],['minutes','阅读时间']
  ];
  for (const [value,label] of choices) metric.add(new Option(label,value));
  let rate = 300;
  const valid = n => Number.isInteger(n) && n > 0 && n <= 10000;
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (choices.some(([value]) => value===saved?.indicator)) metric.value=saved.indicator;
    if (valid(saved?.rate)) rate=saved.rate;
  } catch {}
  speed.value=rate;
  function change(){
    if(!valid(speed.valueAsNumber)){
      speed.value=rate;
      notify('阅读速度需要 1 到 10000 之间的整数');
    }
    rate=speed.valueAsNumber;
    try{localStorage.setItem(key,JSON.stringify({rate,indicator:metric.value}))}catch{}
    refresh();schedule();
  }
  metric.onchange=speed.onchange=change;
  speed.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();speed.blur()}};
  panel.append(title,closeButton,where,summary,selectionInfo,action,preferences,navigation,progress);
  const minutes=s=>Math.ceil(s.words/rate);
  function indicator(s){
    switch(metric.value){
      case 'characters':return format(s.characters)+' 个源码字符';
      case 'graphemes':return s.graphemesLimited?'字素簇统计超限':format(s.graphemes)+' 个源码字素簇';
      case 'lines':return format(s.lines??s.breaks+1)+' 行';
      case 'minutes':return '约 '+format(minutes(s))+' 分钟';
      default:return format(s.words)+' 字';
    }
  }

  function statsText(s,full=false) {
    let result=format(s.characters)+' 个源码字符 · '+format(s.lines ?? s.breaks + 1)+' 行 · 约 '+format(minutes(s))+' 分钟';
    if(s.graphemes!=null){
      result+='\n'+(s.graphemesLimited?'跨段组合字符过长，字素簇统计超限':format(s.graphemes)+' 个源码字素簇');
      if(s.visible!=null)result+=' · '+format(s.visible)+' 个正文字素簇';
    }
    if(full){
      const bytes=state.large?s.bytes:new TextEncoder().encode(serialized()).length;
      if(bytes!=null)result+='\nUTF-8 文件内容 '+format(bytes)+' 字节';
    }
    return result;
  }
  function pageStatus() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!state.large || selected) return;
      const line = sourceMetrics.currentLine(), stats = sourceMetrics.counts();
      const details = [(fileInfo.size/1048576).toFixed(1)+' MiB',pageBusy?'正在处理…':flow.percent+'%'];
      if (line) details.push('第 '+format(line)+' 行');
      if (stats) details.push(indicator(stats));
      box.textContent = metric.value!=='auto'&&stats ? indicator(stats)+' · '+details[1] : details.join(' · ');
      box.title = (stats ? statsText(stats) : '文档统计') + ' · ' + jumpLabel();
    });
  }
  function schedule() {
    clearTimeout(timer);
    const opening=fresh;fresh=false;
    const next=opening ? null : panel.contains(document.activeElement) ? selected : selectedStats.selection();
    if(next!==selected){
      selected=next;
      selectionInfo.hidden=!selected;
      if(selected){
        selectionInfo.textContent=box.textContent='正在统计选区…';
        box.title='';
      }
    }
    selectedStats.read(selected,s=>{
      box.textContent=s.error||'选中 '+indicator(s);
      box.title=s.error||statsText(s);
      selectionInfo.textContent=s.error||'选中字数 '+format(s.words)+'\n'+statsText(s);
    });
    if(selected)return;
    if (state.large) return pageStatus();
    const text = state.text;
    if (text.length > 100000) {
      const known = sourceMetrics.counts();
      if(known){
        box.textContent=indicator(known);box.title=statsText(known);
        return;
      }
      // Selections and status notifications can fire repeatedly for one
      // keystroke. Encode the normalized source once, after the typing burst.
      // Opening still needs a size on its first frame.
      function showSize(){
        if(size?.text!==text)size={text,label:Math.ceil(new TextEncoder().encode(text).length/1024)+' KiB'};
        if(box.textContent!==size.label)box.textContent=size.label;
        if(box.title!=='点击查看文档统计')box.title='点击查看文档统计';
      }
      if(opening||size?.text===text)return showSize();
      if(size?.label!==box.textContent&&box.textContent!=='正在统计…'){
        box.textContent='正在统计…';box.title='';
      }
      timer=setTimeout(showSize,160);
      return;
    }
    function show(){
      const s=documentCount();
      box.textContent=indicator(s);
      box.title=statsText(s);
    }
    if(measured?.text===text||opening&&text.length<=8192)return show();
    if(opening){box.textContent='正在统计…';box.title=''}
    timer=setTimeout(show,160);
  }
  function refresh() {
    const line = sourceMetrics.currentLine();
    where.textContent = line ? '当前位置 · 第 '+format(line)+' 行' : '统计后可查看当前行号';
    const s = source() ? sourceMetrics.counts() : documentCount();
    action.hidden = !!s;
    summary.textContent = s ? (source()?'源码字数 ':'字数 ')+format(s.words)+'\n'+statsText(s,true)
      : '按需统计 Markdown 源码。中文逐字计数，连续的字母和数字计为一字。';
  }
  function close(restore = false) {
    if (!panel.isConnected) return;
    task++;
    sourceMetrics.cancel();
    panel.remove();
    box.setAttribute('aria-expanded','false');
    if (restore) (previous?.isConnected ? previous : box).focus({preventScroll:true});
    previous = null;
  }
  function open() {
    if (pageBusy || composing) return;
    if (!panel.isConnected) {
      schedule();
      previous = document.activeElement;
      document.body.append(panel);
      box.setAttribute('aria-expanded','true');
      action.disabled = jump.disabled = false;
      input.value = '';
      progress.textContent = '';
      refresh();
    }
    input.focus({preventScroll:true});
    input.select();
  }
  action.onclick = async () => {
    const id = ++task;
    progress.textContent = '正在统计…';
    action.disabled = jump.disabled = true;
    try {
      await sourceMetrics.read((percent,row) => {
        if (id === task) progress.textContent = '正在统计 · '+percent+'% · '+format(row.words)+' 字';
      });
      if (id !== task) return;
      progress.textContent = '';
      refresh();
      schedule();
    } catch (error) {
      if (id === task) progress.textContent = error.message;
    } finally {
      if (id === task) action.disabled = jump.disabled = false;
    }
  };
  jump.onclick = async () => {
    const line = input.value.trim();
    if (!/^[1-9]\d*$/.test(line) || !Number.isSafeInteger(Number(line))) {
      progress.textContent = '请输入大于零的整数行号';
      input.focus();input.select();return;
    }
    if (pageBusy || composing || jump.disabled) return;
    const id = ++task;
    action.disabled = jump.disabled = true;
    progress.textContent = '正在定位…';
    try {
      const point = await sourceMetrics.locate(Number(line),percent => {
        if (task === id) progress.textContent = '正在定位 · '+percent+'%';
      });
      if (task !== id || pageBusy || composing) return;
      if (state.large || state.dense) {
        const moved = await flow.jump(point,undefined,!state.readOnly || state.raw);
        if (!moved) throw Error('无法跳转到指定行');
      } else if (state.readOnly && !state.raw) {
        const target = blocks.find(b => b.end >= point.offset) ?? blocks.at(-1);
        target?.node.scrollIntoView({block:'center'});
      } else draw(point.offset);
      if (task === id) { close(); schedule(); }
    } catch (error) {
      if (task === id) {
        progress.textContent = error.message;
        input.focus();input.select();
      }
    } finally {
      if (task === id) action.disabled = jump.disabled = false;
    }
  };
  input.onkeydown = event => {
    if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      jump.click();
    }
  };
  closeButton.onclick = () => close(true);
  box.addEventListener('mousedown',event => event.preventDefault());
  box.onclick = () => panel.isConnected ? close(true) : open();
  box.onkeydown = event => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); }
  };
  document.addEventListener('pointerdown',event => {
    if (!panel.contains(event.target) && !box.contains(event.target)) close();
  },true);
  document.addEventListener('keydown',event => {
    if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey &&
        !(event.metaKey && macSelection()) && event.key.toLowerCase() === 'l' && !event.isComposing && event.keyCode !== 229 &&
        !event.target.closest?.('dialog,.grid-editor')) {
      event.preventDefault(); event.stopPropagation(); open(); return;
    }
    if (panel.isConnected && event.key === 'Escape' && !event.isComposing) {
      event.stopPropagation(); event.preventDefault(); close(true);
    }
  },true);
  hooks.status.push(schedule);
  hooks.start.push(() => {
    jump.title=jumpLabel();
    pageReset.push(() => {
      clearTimeout(timer);
      fresh=true;measured=size=null;
      close();selected=null;selectionInfo.hidden=true;selectedStats.read(null);
      box.textContent='正在统计…';box.title='';
    });
    pageChanged.push(() => close());
    hooks.changes.push(() => close());
  });
  document.addEventListener('selectionchange',schedule);
  function leaveEditor(){
    if(selected&&macSelection())schedule();
  }
  return {pageStatus,schedule,leaveEditor};
})();
