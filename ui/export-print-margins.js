// Print margin templates are local to this document. Only the three page
// variables below are compiled into CSS counters. All other text is literal.
const printMargins=(()=>{
  const empty={header:'',footer:'',topAlign:'left',bottomAlign:'right',skipFirst:false};
  const align=['left','center','right'];
  const counters=new Map([['pageNo','page'],['pageCount','pages'],['totalPages','pages']]);
  let local=empty;
  hooks.start.push(()=>resetHooks.push(()=>{local=empty}));
  function supported(){
    try{
      const sheet=new CSSStyleSheet();
      sheet.insertRule('@page { @top-center { content:"x" } }');
      return !!sheet.cssRules[0].cssRules?.length;
    }catch{return false}
  }
  function mount(form){
    const panel=document.createElement('details');
    const line=(label,name,where,example)=>'<div class="export-row"><label>'+label+
      '<input name="'+name+'" maxlength="240" placeholder="'+example+'"></label>'+
      '<label>位置<select name="'+where+'"><option value="left">靠左</option>'+
      '<option value="center">居中</option><option value="right">靠右</option></select></label></div>';
    panel.id='print-margins';
    panel.innerHTML='<summary>页眉、页脚与页码</summary>'+
      line('页眉','header','topAlign','${title} · ${author}')+
      line('页脚','footer','bottomAlign','${pageNo} / ${pageCount}')+
      '<div class="export-section"><label class="export-check"><input type="checkbox" name="skipFirst">首页不显示</label>'+
      '<button type="button" name="pageNumbers">插入页码和总页数</button></div>'+
      '<p>仅当前文稿生效。可用 <code>${title}</code>、<code>${author}</code>、<code>${today}</code> 或 <code>${currentFileName}</code>。'+
      '开启文首 YAML 后还可用 <code>${项目.编号}</code> 等字段，header 和 footer 可覆盖此处设置。</p>'+
      '<p class="print-support"></p>';
    form.querySelector('.export-actions').before(panel);
    panel.querySelector('.print-support').textContent=supported()?
      '建议关闭系统自带的页眉和页脚。首页仍计入总页数。':
      '当前打印引擎不支持自定义页边内容，请改用系统打印选项或在新版 Chromium 浏览器中打印。';
    const fields=form.elements;
    fields.pageNumbers.onclick=()=>{
      const field=fields.footer,tag='${pageNo} / ${pageCount}';
      const start=field.selectionStart,end=field.selectionEnd;
      if(field.value.length+tag.length-(end-start)>field.maxLength)return;
      field.setRangeText(tag,start,end,'end');
      field.dispatchEvent(new Event('input',{bubbles:true}));
      field.focus();
    };
    function fill(values){
      for(const key of Object.keys(empty)){
        if(key==='skipFirst')fields[key].checked=values[key];
        else fields[key].value=values[key];
      }
    }
    fill(local);
    return {
      reset:()=>fill(empty),
      apply(){
        const values={skipFirst:fields.skipFirst.checked};
        for(const key of ['header','footer'])values[key]=fields[key].value.trim().slice(0,240);
        for(const key of ['topAlign','bottomAlign']){
          const value=fields[key].value;
          values[key]=align.includes(value)?value:empty[key];
        }
        local=values;
      },
      validate(values,source){
        const yaml=fields.yaml.checked?printDocumentFields.scalars(source):new Map();
        for(const [name,side,label] of [['header','top','页眉'],['footer','bottom','页脚']]){
          if((yaml.get(name)??fields[name].value).trim()&&values[side]<10)
            return '请为'+label+'留出至少 10 mm 的'+(side==='top'?'上':'下')+'边距。';
        }
        return '';
      }
    };
  }
  function quote(text){
    return '"'+text.replace(/["\\<>\x00-\x1f\x7f]/g,c=>'\\'+c.codePointAt(0).toString(16)+' ')+'"';
  }
  function content(template,data){
    const tokens=[];
    let from=0;
    for(const match of template.matchAll(/\$\{([\p{L}_][\p{L}\p{N}_.-]{0,127})\}/gu)){
      if(match.index>from)tokens.push(quote(template.slice(from,match.index)));
      const name=match[1];
      tokens.push(counters.has(name)?'counter('+counters.get(name)+')':quote(data.get(name)??''));
      from=match.index+match[0].length;
    }
    if(from<template.length)tokens.push(quote(template.slice(from)));
    return tokens.join(' ');
  }
  function css(article,layout,color='#555'){
    const data=printDocumentFields.values(article);
    if(!data)return '';
    let rules='',first='';
    for(const [key,side,position] of [['header','top','topAlign'],['footer','bottom','bottomAlign']]){
      const text=(data.get(key)??local[key]).trim().slice(0,512);
      if(!text||layout[side]<10)continue;
      const box='@'+side+'-center';
      rules+=box+'{content:'+content(text,data)+';width:100%;text-align:'+local[position]+
        ';font:9pt/1.2 system-ui,sans-serif;color:'+color+';white-space:nowrap;overflow:hidden;text-overflow:ellipsis}';
      if(local.skipFirst)first+=box+'{content:none}';
    }
    return (rules?'@page{'+rules+'}':'')+(first?'@page:first{'+first+'}':'');
  }
  return {mount,css};
})();
