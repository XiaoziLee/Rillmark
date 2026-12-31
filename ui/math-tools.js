// TeX snippets are plain source plus transient UTF-16 tab stops. Only
// the resulting TeX enters the normal document history or clipboard.
const mathTools=(()=>{
  const templates=[
    ['分式','\\frac{«a»}{«b»}'],
    ['平方根','\\sqrt{«x»}'],
    ['上标','{«x»}^{«n»}'],
    ['下标','{«x»}_{«i»}'],
    ['圆括号矩阵','\\begin{pmatrix}\n«a» & «b» \\\\\n«c» & «d»\n\\end{pmatrix}'],
    ['方括号矩阵','\\begin{bmatrix}\n«a» & «b» \\\\\n«c» & «d»\n\\end{bmatrix}'],
    ['方程组','\\begin{cases}\n«x+y» &= «2» \\\\\n«x-y» &= «0»\n\\end{cases}'],
    ['多行对齐','\\begin{aligned}\n«a» &= «b+c» \\\\\n&= «d»\n\\end{aligned}'],
    ['求和','\\sum_{«i=1»}^{«n»} «a_i»',2],
    ['定积分','\\int_{«a»}^{«b»} «f(x)»\\,d«x»',2],
    ['极限','\\lim_{«x»\\to «0»} «f(x)»',2],
    ['二项式','\\binom{«n»}{«k»}']
  ];
  function snippet([,pattern,wrap=0],at,picked=''){
    let text='',count=0,last=0;
    const slots=[];
    for(const match of pattern.matchAll(/«([^»]+)»/gu)){
      text+=pattern.slice(last,match.index);
      const start=at+text.length;
      const selected=count++===wrap&&picked;
      text+=selected||match[1];
      if(!selected)slots.push({start,end:at+text.length});
      last=match.index+match[0].length;
    }
    text+=pattern.slice(last);
    return {text,slots,end:at+text.length};
  }
  let samples,catalog,catalogPhysics,catalogDisplay;
  function templateSamples(){
    if(!samples){
      const text=templates.map(item=>'$$\n'+snippet(item,0).text+'\n$$').join('\n\n');
      samples=call({op:'render',text,inline:false}).map(block=>block.html);
    }
    return samples;
  }
  function canEdit(ui){
    return active?.mathUI===ui&&ui.bar.isConnected&&!composing&&!state.readOnly&&!pageBusy&&!state.raw&&
      (!ui.cell||!switching&&macGridHistory.owns(ui.field)&&ui.field===document.activeElement&&
        ui.cell.raw===macGridLines.raw(ui.field));
  }
  function control(parent,name,label,title,onClick){
    const button=document.createElement('button');
    button.type='button';
    button.className=name;
    button.textContent=label;
    button.title=title;
    button.onmousedown=e=>e.preventDefault();
    button.onclick=onClick;
    parent.append(button);
    return button;
  }
  function focusRange(ui,from,to=from){
    ui.field.focus({preventScroll:true});
    ui.field.setSelectionRange(from,to);
    if(ui.cell)macGridLive.refresh();
    else markCaret();
  }
  function progress(ui){
    const s=ui.session;
    ui.step.hidden=!s;
    if(!s)return;
    ui.back.disabled=s.index===0;
    ui.count.textContent=(s.index+1)+' / '+s.slots.length;
    ui.next.title=s.index===s.slots.length-1?'移到模板末尾 (Tab)':'下一项 (Tab)';
  }
  function move(ui,index){
    const s=ui.session;
    if(!s||!canEdit(ui))return;
    const slot=s.slots[index];
    if(slot){
      s.index=index;
      focusRange(ui,slot.start,slot.end);
    }else{
      focusRange(ui,index<0?s.slots[0].start:s.end);
      ui.session=null;
    }
    progress(ui);
    showCaret();
  }
  function retainStops(ui){
    const s=ui.session,value=ui.field.value;
    if(!s||value===s.previous)return;
    const slot=s.slots[s.index],delta=value.length-s.previous.length;
    // Changes outside this placeholder invalidate every later offset.
    if(slot.end+delta<slot.start||!value.startsWith(s.previous.slice(0,slot.start))||
       !value.endsWith(s.previous.slice(slot.end))){
      ui.session=null;
      progress(ui);
      return;
    }
    slot.end+=delta;
    for(let i=s.index+1;i<s.slots.length;i++){
      s.slots[i].start+=delta;
      s.slots[i].end+=delta;
    }
    s.end+=delta;
    s.previous=value;
  }
  function close(ui){
    if(ui.menu?.list.classList.contains('mac-inline-picker'))macInlineFloat.menu(null);
    ui.menu?.list.remove();
    ui.menu?.sample?.remove();
    ui.menu=null;
    ui.trigger.setAttribute('aria-expanded','false');
    ui.field.removeAttribute('aria-autocomplete');
    ui.field.removeAttribute('aria-controls');
    ui.field.removeAttribute('aria-activedescendant');
  }
  function accept(ui,index){
    if(!canEdit(ui)||!ui.menu)return;
    const {from,to,items,command,anchor}=ui.menu;
    const field=ui.field;
    const old=field.value;
    close(ui);
    if(command&&(field.selectionStart!==anchor||field.selectionEnd!==anchor))return;
    const insert=snippet(items[index],from,command?'':old.slice(from,to));
    if(ui.cell||active.inlineEquation)insert.text=insert.text.replaceAll('\n',' ');
    const value=old.slice(0,from)+insert.text+old.slice(to);
    const outer=ui.session;
    const hole=outer?.slots[outer.index];
    const nested=hole&&from>=hole.start&&to<=hole.end;
    if(ui.cell){
      if(old!==ui.last||!macGridFormat.snippet(field,ui.cell,from,to,insert,value))return;
    }else{
      replaceActive(value);
      field.value=value;
    }
    ui.last=value;
    if(nested){
      // Completing a square root in a numerator must not drop the
      // enclosing fraction's denominator or its final exit position.
      retainStops(ui);
      if(insert.slots.length)outer.slots.splice(outer.index,1,...insert.slots);
    }else ui.session=insert.slots.length?{...insert,index:0,previous:value}:null;
    const slot=insert.slots[0];
    if(slot)focusRange(ui,slot.start,slot.end);
    else focusRange(ui,insert.end);
    progress(ui);
    if(ui.cell)macGridLive.refresh();
    else{styleField();showCaret()}
  }
  function highlight(ui,index){
    const menu=ui.menu;
    const {list,items}=menu;
    menu.index=(index+items.length)%items.length;
    for(const [i,child] of Array.from(list.children).entries()){
      child.setAttribute('aria-selected',String(i===menu.index));
    }
    const option=list.children[menu.index];
    ui.field.setAttribute('aria-activedescendant',option.id);
    if(!menu.command&&!menu.inline)option.scrollIntoView({block:'nearest'});
    else{
      const preview=active.node.querySelector('.equation-preview,.inline-preview');
      if(!menu.inline&&!preview.querySelector('math')){
        // Keep a tentative completion separate from the actual preview. An
        // unfinished control word is normal typing, not yet a TeX error.
        const sample=menu.sample??=document.createElement('div');
        sample.className='math-sample';
        const body=snippet(items[menu.index],0).text;
        const [block]=call({op:'render',text:'$$\n'+body+'\n$$'});
        sample.innerHTML=block?.html.includes('<math')?block.html:'';
        if(!sample.childElementCount)sample.textContent=items[menu.index][0];
        const hint=document.createElement('small');
        hint.textContent='候选 · Tab 补全 · Esc 取消';
        sample.append(hint);
        preview.before(sample);watchMacRules(sample);
      }
      const top=option.offsetTop;
      if(top<list.scrollTop)list.scrollTop=top;
      else if(top+option.offsetHeight>list.scrollTop+list.clientHeight)
        list.scrollTop=top+option.offsetHeight-list.clientHeight;
    }
  }
  function placeCompletions(ui){
    const {list,anchor}=ui.menu;
    if(ui.menu.inline)return macInlineFloat.menu(list);
    const field=ui.field,style=getComputedStyle(field);
    const probe=document.createElement('div'),marker=document.createElement('span');
    Object.assign(probe.style,{position:'absolute',top:0,left:0,visibility:'hidden',pointerEvents:'none',
      width:field.clientWidth+'px',whiteSpace:'pre-wrap',overflowWrap:'anywhere',font:style.font,
      lineHeight:style.lineHeight,padding:style.padding,tabSize:style.tabSize,letterSpacing:style.letterSpacing});
    marker.textContent='\u200b';
    probe.append(field.value.slice(0,anchor),marker);
    active.node.append(probe);
    const x=field.offsetLeft+marker.offsetLeft;
    const y=field.offsetTop+marker.offsetTop-field.scrollTop;
    const bottom=y+marker.offsetHeight+5;
    probe.remove();
    const frame=scrollPane.getBoundingClientRect(),origin=active.node.getBoundingClientRect().top;
    const below=frame.bottom-origin-bottom-6,above=origin+y-frame.top-10;
    const up=below<list.offsetHeight&&above>below;
    list.style.maxHeight=Math.max(36,Math.min(200,up?above:below))+'px';
    list.style.top=(up?y-list.offsetHeight-6:bottom)+'px';
    list.style.left=Math.max(0,Math.min(x,field.clientWidth-list.offsetWidth))+'px';
  }
  // Only catalogue snippets enter this batch. Keep the actual equation
  // separate from tentative command examples and never touch the field.
  function inlineSamples(list,items){
    const text=items.map(item=>'$$\n'+snippet(item,0).text+'\n$$').join('\n\n');
    const blocks=call({op:'render',text,inline:false});
    if(blocks.length!==items.length)return;
    for(const [i,option] of Array.from(list.children).entries()){
      const [label,,,command]=items[i];
      option.setAttribute('aria-label',command+' '+label);
      const sample=document.createElement('span');
      sample.className='mac-option-example';sample.setAttribute('aria-hidden','true');
      sample.innerHTML=blocks[i].html;
      const math=sample.querySelector('math');
      if(!math||math.querySelector('mtable')||!math.textContent.trim()||/^\\(?:smash|math[clr]lap)$/.test(command))continue;
      // One visual symbol is enough for entries such as alpha or infty.
      if(label===math.textContent)option.lastElementChild.hidden=true;
      sample.replaceChildren(math);option.append(sample);watchMacRules(sample);
    }
  }
  function suggest(ui){
    const field=ui.field,offset=field.selectionStart;
    if(!canEdit(ui)||field!==document.activeElement||field.selectionEnd!==offset||
       !/[A-Za-z{*]/.test(field.value[offset-1]??'')||field.value.length>32000)return;
    const bounds=ui.cell??active.inlineEquation??equationBounds(field.value);
    const display=!ui.cell&&!active.inlineEquation;
    if(!catalog||catalogPhysics!==syntaxFeatures.physics||catalogDisplay!==display){
      catalogPhysics=syntaxFeatures.physics;
      catalogDisplay=display;
      catalog=texCommands(templates,catalogPhysics,catalogDisplay);
    }
    const result=texCompletions(field.value,offset,bounds,catalog);
    if(!result)return;
    const list=document.createElement('div');
    const inline=!!macInlineFloat?.sourceBox(field,true);
    ui.menu={list,inline,command:true,anchor:offset,...result};
    list.id='math-options';
    list.className='math-completions';
    list.setAttribute('role','listbox');
    list.setAttribute('aria-label','TeX 命令');
    result.items.forEach(([label,,,command],i)=>{
      const option=control(list,'math-option',command,label,()=>accept(ui,i));
      option.id='math-option-'+i;
      option.tabIndex=-1;
      option.setAttribute('role','option');
      const help=document.createElement('span');
      help.textContent=label;
      option.append(help);
    });
    if(inline){
      inlineSamples(list,result.items);
      ui.bar.querySelector('.mac-tex-draft')?.addEventListener('click',()=>close(ui),{once:true});
    }
    active.node.append(list);
    field.setAttribute('aria-controls',list.id);
    field.setAttribute('aria-autocomplete','list');
    placeCompletions(ui);
    highlight(ui,0);
  }
  function openTemplates(ui){
    if(!canEdit(ui))return;
    if(ui.menu?.command)close(ui);
    else if(ui.menu){close(ui);return}
    const range=ui.cell??active.inlineEquation??equationBounds(ui.field.value);
    if(!range)return;
    const [from,to]=[ui.field.selectionStart,ui.field.selectionEnd].map(i=>Math.max(range.start,Math.min(i,range.end)));
    const list=document.createElement('div');
    const inline=!!macInlineFloat?.sourceBox(ui.field);
    ui.menu={list,inline,items:templates,from,to};
    list.id='math-options';
    list.className='math-templates';
    list.setAttribute('role','listbox');
    list.setAttribute('aria-label','公式模板');
    const samples=templateSamples();
    templates.forEach(([label],i)=>{
      const option=control(list,'math-option','',label,()=>accept(ui,i));
      option.id='math-option-'+i;
      option.tabIndex=-1;
      option.setAttribute('role','option');
      option.setAttribute('aria-label',label);
      const preview=document.createElement('span');
      preview.innerHTML=samples[i];
      option.append(preview,label);
    });
    active.node.append(list);watchMacRules(list);
    if(inline)macInlineFloat.menu(list);
    ui.trigger.setAttribute('aria-expanded','true');
    ui.field.setAttribute('aria-controls',list.id);
    ui.field.focus({preventScroll:true});
    highlight(ui,0);
  }
  function setup(field,bar,cell){
    const ui=active.mathUI={field,bar,cell,last:field.value,inlineStart:cell?.start??active.inlineEquation?.start};
    ui.trigger=control(bar,'math-templates-toggle','模板 ▾','选择公式模板 (Alt + ↓)',()=>openTemplates(ui));
    ui.trigger.setAttribute('aria-haspopup','listbox');
    ui.trigger.setAttribute('aria-expanded','false');
    ui.trigger.setAttribute('aria-keyshortcuts','Alt+ArrowDown');
    ui.step=document.createElement('span');
    ui.step.className='math-steps';
    ui.step.hidden=true;
    ui.back=control(ui.step,'math-back','‹','上一项 (Shift + Tab)',()=>move(ui,ui.session.index-1));
    ui.count=document.createElement('span');
    ui.step.append(ui.count);
    ui.next=control(ui.step,'math-next','›','下一项 (Tab)',()=>move(ui,ui.session.index+1));
    bar.querySelector('.equation-done').before(ui.trigger,ui.step);
    return ui;
  }
  function remove(ui){
    close(ui);
    ui.trigger.remove();ui.step.remove();
    if(active?.mathUI===ui)delete active.mathUI;
  }
  function releaseCell(bar){
    if(active?.mathUI?.cell&&active.mathUI.bar===bar)remove(active.mathUI);
  }
  function update(field,bar,cell){
    const old=active.mathUI;
    if(old&&(old.bar!==bar||old.field!==field||old.inlineStart!==(cell?.start??active.inlineEquation?.start)))
      remove(old);
    if(!bar)return;
    const ui=active.mathUI??setup(field,bar,cell);
    ui.cell=cell;
    if(ui.menu)close(ui);
    retainStops(ui);
    if(ui.last!==field.value){
      ui.last=field.value;
      suggest(ui);
    }
  }
  hooks.start.push(()=>hooks.update.push(field=>update(field,active.node.querySelector('.equation-tools,.inline-math-tools'))));
  function dismiss(e){
    const ui=active?.mathUI;
    if(!ui?.menu||ui.trigger.contains(e.target)||ui.menu.list.contains(e.target))return;
    if(e.type==='focusin'&&e.target===ui.field)return;
    // Moving the preview before click would lose the source selection.
    if(e.type==='pointerdown'&&e.target.closest('.mac-tex-docked .mac-tex-draft'))return;
    close(ui);
  }
  document.addEventListener('pointerdown',dismiss,true);
  document.addEventListener('focusin',dismiss);
  paper.addEventListener('compositionstart',dismiss);
  window.addEventListener('resize',()=>{
    const ui=active?.mathUI;
    if(ui?.menu?.command)placeCompletions(ui);
  });
  function keys(e,key,mod){
    const ui=active?.mathUI;
    if(!ui||ui.field!==e.target||!canEdit(ui)||mod)return false;
    if(e.altKey&&key==='arrowdown'){
      e.preventDefault();
      if(!e.repeat)openTemplates(ui);
      return true;
    }
    if(e.altKey)return false;
    const {menu,session}=ui;
    if(menu){
      if(menu.command&&['arrowleft','arrowright','home','end'].includes(key)){close(ui);return false}
      if(key==='escape')close(ui);
      else if((key==='enter'||key==='tab')&&!e.shiftKey)accept(ui,menu.index);
      else if(key==='home'||key==='end')highlight(ui,key==='home'?0:menu.items.length-1);
      else if(['arrowup','arrowdown','arrowleft','arrowright'].includes(key)){
        const cols=getComputedStyle(menu.list).gridTemplateColumns.split(' ').length;
        const step={arrowup:-cols,arrowdown:cols,arrowleft:-1,arrowright:1}[key];
        highlight(ui,menu.index+step);
      }else return false;
    }else if(session&&(key==='escape'||key==='tab')){
      const {start,end}=session.slots[session.index];
      if(key==='escape'||ui.field.selectionStart<start||ui.field.selectionEnd>end){
        ui.session=null;
        progress(ui);
        if(key!=='escape')return false;
      }else move(ui,session.index+(e.shiftKey?-1:1));
    }else return false;
    e.preventDefault();
    return true;
  }
  hooks.key.unshift(keys);
  // The cell editor consumes Tab, Enter, Escape and arrows before the
  // paragraph key handler. Give only a live math picker or slot priority.
  if(desktop&&window.__rillMac===true)paper.addEventListener('keydown',event=>{
    if(!active?.mathUI?.cell||event.defaultPrevented||event.isComposing||event.keyCode===229)return;
    if(keys(event,event.key.toLowerCase(),event.metaKey||event.ctrlKey))event.stopPropagation();
  },true);
  return {cell:update,releaseCell};
})();
