// Keep raw line endings and BOMs. Search a small neighborhood for the next
// common line rather than allocating a line-by-line matrix. Dense changes
// can merge into a longer section, never disappear.
function diskDifferences(left,right){
  const end=/\r\n?|\n/g;
  function next(s,at){
    end.lastIndex=at;
    return end.test(s)?end.lastIndex:s.length;
  }
  function lines(s,at){
    const items=[];
    for(let i=0;i<16&&at<s.length;i++){
      const to=next(s,at);
      items.push({at,value:s.slice(at,to)});
      at=to;
    }
    return {items,at};
  }
  const hunks=[];
  let a=0,b=0,line=1,other=1;
  while(a<left.length||b<right.length){
    const x=next(left,a),y=next(right,b);
    if(x-a===y-b&&left.slice(a,x)===right.slice(b,y)){
      a=x;b=y;line++;other++;continue;
    }
    if(hunks.length>=512){
      hunks.at(-1).x=left.length;hunks.at(-1).y=right.length;break;
    }
    const l=lines(left,a),r=lines(right,b);
    const positions=new Map();
    for(let i=r.items.length-1;i>=0;i--)positions.set(r.items[i].value,i);
    let i=l.items.length,j=r.items.length;
    for(let step=0;step<l.items.length;step++){
      const found=positions.get(l.items[step].value);
      if(found!==undefined&&step+found<i+j){i=step;j=found}
    }
    const previous=hunks.at(-1);
    if(!previous||previous.x!==a||previous.y!==b)hunks.push({a,b,line,other});
    a=l.items[i]?.at??l.at;b=r.items[j]?.at??r.at;
    line+=i;other+=j;
    hunks.at(-1).x=a;hunks.at(-1).y=b;
  }
  return hunks;
}

function showDiskDifferences(panel,local,info){
  const remote=info.text;
  const parts=diskDifferences(local,remote);
  const summary=document.createElement('p');
  summary.textContent=(info.revised?'磁盘内容再次变化，当前显示新版本。':'')+
    (info.fragment?'仅对照第 '+(info.page+1)+' 区段。前文增删可能改变分段位置。':'')+
    (parts.length?'行尾标记显示 CR 和 LF。':'对照范围内的原文一致。');
  panel.replaceChildren(summary);
  if(!parts.length)return;
  const view=document.createElement('div');
  view.innerHTML=`<div class="disk-steps"><button id="disk-prev">上一处</button>
    <output></output><button id="disk-next">下一处</button></div>
    <div class="disk-columns"><section><strong></strong><pre tabindex="0"></pre></section>
      <section><strong></strong><pre tabindex="0"></pre></section></div>
    <div class="disk-steps" hidden><button id="disk-back">上段</button>
      <output></output><button id="disk-forward">下段</button></div>`;
  panel.append(view);
  const get=key=>view.querySelector(key);
  const columns=view.querySelectorAll('section');
  const visible=s=>s.replace(/\ufeff/g,'⟨BOM⟩').replace(/\r\n?|\n/g,
    sep=>(sep==='\r\n'?'⟨CRLF⟩':sep==='\r'?'⟨CR⟩':'⟨LF⟩')+'\n');
  // A long single line is independently paginated. Avoid breaking surrogate
  // pairs and CRLF, and avoid ever building a multi-MiB DOM for one hunk.
  const boundary=(s,at)=>at>0&&at<s.length&&(
    (s.charCodeAt(at)&0xfc00)===0xdc00||(s[at]==='\n'&&s[at-1]==='\r'))?at-1:at;
  let index=0,page=0;
  const step=4096;
  function render(){
    const {a,b,x,y,line,other}=parts[index];
    get('#disk-prev').disabled=!index;
    get('#disk-next').disabled=index+1===parts.length;
    get('output').textContent='差异 '+(index+1)+' / '+parts.length;
    const pages=Math.ceil(Math.max(x-a,y-b)/step);
    view.lastElementChild.hidden=pages<2;
    view.lastElementChild.querySelector('output').textContent=(page+1)+' / '+pages;
    get('#disk-back').disabled=!page;
    get('#disk-forward').disabled=page+1>=pages;
    function fill(column,title,source,row,begin,end){
      column.querySelector('strong').textContent=title+' · '+(info.fragment?'区段内':'')+'第 '+row+' 行起';
      const area=column.querySelector('pre');
      area.replaceChildren();
      const from=boundary(source,Math.min(end,begin+page*step));
      const to=boundary(source,Math.min(end,begin+(page+1)*step));
      if(from===to){area.textContent='（此处无内容）';return}
      if(from===begin)area.append(visible(source.slice(boundary(source,Math.max(0,from-90)),from)));
      const mark=document.createElement('mark');
      mark.textContent=visible(source.slice(from,to));
      area.append(mark);
      if(to===end)area.append(visible(source.slice(to,boundary(source,to+90))));
      area.scrollTop=0;
    }
    fill(columns[0],'当前编辑',local,line,a,x);
    fill(columns[1],'磁盘文稿',remote,other,b,y);
  }
  get('#disk-prev').onclick=()=>{index--;page=0;render()};
  get('#disk-next').onclick=()=>{index++;page=0;render()};
  get('#disk-back').onclick=()=>{page--;render()};
  get('#disk-forward').onclick=()=>{page++;render()};
  render();
}
