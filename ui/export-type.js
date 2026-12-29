// A missing value inherits the existing print rules, including optional
// local styles. Do not copy arbitrary preference text to a CSS declaration.
function printTypeOptions(){
  const sizes=[8,9,10,10.5,11,12,13,14,15,16,18,20];
  const heights=[1,1.15,1.25,1.4,1.5,1.65,1.75,1.8,2,2.25,2.5];
  const groups=[3,4,5,6,8,10,12];
  const extra={fontPoints:value=>sizes.includes(value),lineHeight:value=>heights.includes(value),
    tableColumns:value=>groups.includes(value)};
  const valid=values=>Object.entries(extra).every(([key,check])=>!Object.hasOwn(values,key)||check(values[key]));
  function mount(form){
    const row=document.createElement('div');
    row.className='export-row';
    function field(key,caption,items){
      const label=document.createElement('label');
      label.textContent=caption;
      const select=document.createElement('select');
      select.name=key;
      select.append(new Option('随样式',''));
      for(const value of items)select.append(new Option(String(value),String(value)));
      label.append(select);
      row.append(label);
    }
    field('fontPoints','正文字号 (pt)',sizes);
    field('lineHeight','行距（倍）',heights);
    const table=document.createElement('label');
    table.append('宽表每组列数（每组重复首列，计入列数）');
    const columns=document.createElement('select');
    columns.name='tableColumns';
    columns.append(new Option('保留原表',''));
    for(const value of groups)columns.append(new Option(value+' 列',String(value)));
    table.append(columns);
    form.querySelector('.print-local').before(row,table);
    return {
      read(){
        const result={};
        for(const key of Object.keys(extra)){
          const value=form.elements[key].value;
          if(value!=='')result[key]=Number(value);
        }
        return result;
      },
      fill(values){
        for(const key of Object.keys(extra))form.elements[key].value=values[key]??'';
      }
    };
  }
  function css(values){
    const size=extra.fontPoints(values.fontPoints)?'font-size:'+values.fontPoints+'pt!important;':'';
    const height=extra.lineHeight(values.lineHeight)?'line-height:'+values.lineHeight+'!important;':'';
    return size||height?'#print-document{'+size+height+'}':'';
  }
  return {mount,extra,valid,css};
}
