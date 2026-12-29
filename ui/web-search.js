// Store only the chosen provider and the literal template. Neither a query
// nor its resolved address is saved in preferences or sent by previewing.
const webSearch=(()=>{
  const services=[
    ['DuckDuckGo','https://duckduckgo.com/?q={query}'],
    ['Bing','https://www.bing.com/search?q={query}'],
    ['百度','https://www.baidu.com/s?wd={query}'],
    ['Google','https://www.google.com/search?q={query}']
  ];
  const key='rillmark.webSearch';
  function selectedText(){
    const item=streamSelection.current;
    if(item)return item.data?.text??'';
    const field=active?.field;
    if(field&&document.activeElement===field)return field.value.slice(field.selectionStart,field.selectionEnd);
    const s=getSelection();
    if(s&&!s.isCollapsed&&paper.contains(s.anchorNode)&&paper.contains(s.focusNode))return s.toString();
    return '';
  }
  function resolve(pattern,query){
    if(!pattern||pattern.length>2048||pattern.split('{query}').length!==2||
        !/^https:\/\/[^/?#{}]+[/?][^#]*\{query\}/i.test(pattern))return;
    try{
      const url=webActions.address(pattern.replace('{query}',()=>encodeURIComponent(query)));
      if(url?.protocol==='https:')return url.href;
    }catch{}
  }
  function search(text=selectedText()){
    if(!text?.trim())return notify('请在正文中选中要搜索的文字');
    if(text.length>768)return notify('选区过长，请选取较短的内容');
    webActions.open(null,(dialog,update)=>{
      const box=dialog.querySelector('section');
      dialog.querySelector('strong').textContent='在网上搜索选中文字';
      box.innerHTML='<blockquote></blockquote><select aria-label="搜索服务"></select>'+
        '<input type="text" aria-label="自定义搜索地址" maxlength="2048" spellcheck="false" autocapitalize="off" autocomplete="off" placeholder="https://example.org/search?q={query}">';
      box.querySelector('blockquote').textContent=text;
      const choice=box.querySelector('select'),input=box.querySelector('input');
      for(const [label] of services)choice.add(new Option(label,label));
      choice.add(new Option('自定义…','custom'));
      try{
        const saved=JSON.parse(localStorage.getItem(key));
        if(saved?.provider==='custom'||services.some(([name])=>name===saved?.provider))choice.value=saved.provider;
        if(typeof saved?.template==='string')input.value=saved.template;
      }catch{}
      const refresh=()=>{
        const custom=choice.value==='custom';
        input.hidden=!custom;
        const pattern=custom?input.value.trim():services[choice.selectedIndex][1];
        const url=resolve(pattern,text);
        update(url);
        dialog.querySelector('small').textContent=url?'确认后将向上方网站发送选中文字。本机只记住搜索服务设置。':
          '请使用 HTTPS 网址，并在路径或查询参数中写一个 {query}。网址过长时请缩短选区。';
      };
      choice.onchange=input.oninput=refresh;
      refresh();
      return ()=>{
        try{localStorage.setItem(key,JSON.stringify({provider:choice.value,template:choice.value==='custom'?input.value.trim():''}))}catch{}
      };
    });
  }
  return {search,resolve,selectedText};
})();
