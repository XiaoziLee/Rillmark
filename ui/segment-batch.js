function lastSearchScalar(text){
  return text.slice(/[\udc00-\udfff]/.test(text.at(-1))?-2:-1);
}
// Simple Unicode case folding preserves the number of scalar values, not
// necessarily their byte lengths. Include one extra scalar for a word edge.
function searchLookahead(query,insensitive,whole){
  return (insensitive?2:1)*query.length-1+(whole?2:0);
}
function searchHead(text,units){
  if(/[\udc00-\udfff]/.test(text.charAt(units)))units++;
  return text.slice(0,units);
}

// Rust certifies a candidate only when there is enough context to rule out
// a longer continuation. A normalized UTF-16 unit needs at least one UTF-8
// byte, so this prefix covers 8 KiB plus a real right neighbour.
async function regexAhead(page,total,read,raw=false){
  const edges=[];
  let suffix='',units=0,more=false;
  for(let j=page+1;j<total;j++){
    const next=await read(j);
    let end=0;
    if(raw){
      while(end<next.length&&units<8193){
        if(next[end]==='\r'&&next[end+1]==='\n')end++;
        end++;units++;
      }
      if(/[\udc00-\udfff]/.test(next.charAt(end))){end++;units++}
      if(suffix.endsWith('\r')&&next.startsWith('\n'))suffix+='\r';
    }else{
      end=searchHead(next,8193-units).length;
      units+=end;
    }
    suffix+=next.slice(0,end);
    if(end)edges.push([j,units]);
    if(units>=8193){
      more=end<next.length||j<total-1;
      break;
    }
  }
  return {suffix,more,edges};
}

// The only unbounded input here is the file itself. Keep the read-ahead
// window small and stage a *single* undoable edit under an explicit budget.
// Original and edited raw strings never pass through textarea normalization.
async function prepareReplacements({store,edits,query,value,valid,progress,insensitive=false,whole=false,regex=false,only=null}){
  const enc=new TextEncoder(),size=text=>enc.encode(text).length;
  if(!query||size(query)>4096||size(value)>16384)
    throw Error('请输入查找内容（最多 4096 字节）和替换内容（最多 16384 字节）');
  const changes=[];
  let count=0,skip=0,bytes=0,keep=false,adjacent=false,found=false,prior='',caret;
  const look=searchLookahead(query,insensitive,whole);
  const check=()=>{if(!valid())throw Error('已取消替换')};
  const yieldTask=()=>new Promise(resolve=>setTimeout(resolve,0));
  await yieldTask();
  check();
  if(regex)call({op:'batchReplace',batch:{query,value,regex,insensitive,whole}});
  const read=async page=>{
    check();
    const [record]=await store.fetch(page,1);
    check();
    const edit=edits.get(page);
    if(edit&&edit.original!==record.text)throw Error('文件内容已改变，未应用更改');
    return edit?.text??record.text;
  };
  let last=performance.now();
  const begin=only?.from.page??0,stop=only?only.to.page+1:store.total;
  if(only&&only.from.offset===0){
    for(let i=begin-1;i>=0&&!prior;i--)prior=lastSearchScalar(pagePlain(await read(i),i));
  }
  for(let first=begin;first<stop;first+=4){
    check();
    const records=await store.fetch(first,Math.min(4,stop-first));
    for(const entry of records){
      check();
      const {page,offset,next,leftCR,rightLF,text:original}=entry;
      const edit=edits.get(page);
      if(edit&&edit.original!==original)throw Error('文件内容已改变，未应用更改');
      const before=edit?.text??original;
      const bom=!page&&before.startsWith('\ufeff')?'\ufeff':'';
      const text=before.slice(bom.length);
      const left=prior;
      if((whole||regex)&&text)prior=lastSearchScalar(text).replace('\r','\n');
      const consume_only=!!only&&page!==begin;
      if(consume_only&&page===only.to.page&&skip!==only.to.offset)
        throw Error('匹配范围已改变，请重新查找');
      const eof=regex&&page===store.total-1;
      if(!only&&!skip&&(!text&&!eof||!regex&&!insensitive&&!text.includes(query[0])))continue;
      if(text.length>1048576||size(text)>1048576)
        throw Error('单个区段超过 1 MiB，未应用更改');
      let suffix='',more=false;
      if(regex&&!consume_only){
        ({suffix,more}=await regexAhead(page,store.total,read,true));
      }else if(!regex&&look&&(insensitive||text.indexOf(query[0],Math.max(0,text.length-look))>=0)){
        for(let j=page+1;j<store.total&&suffix.length<look;j++){
          const raw=edits.get(j)?.text??await read(j);
          suffix+=searchHead(raw,look-suffix.length);
        }
      }
      check();
      const single=only&&!consume_only?{start:only.from.offset,matched:only.matched}:null;
      const result=call({op:'batchReplace',batch:{
        text,query,value,left,suffix,skip,keep,adjacent,insensitive,whole,regex,more,eof,single,consume_only,remaining:100000-count}});
      if(result.caret!=null)caret=result.caret;
      count+=result.count;
      found||=result.found;
      skip=result.skip;
      keep=result.keep;
      adjacent=result.adjacent;
      if(result.text===null)continue;
      const after=bom+result.text;
      bytes+=size(before)+size(after);
      if(bytes>8*1024*1024||changes.length>=256)
        throw Error('替换撤销数据超过 8 MiB 或 256 个区段，未应用更改，请缩小查找范围');
      changes.push({page,offset,next,leftCR,rightLF,original,before,after});
    }
    const done=first+records.length;
    if(performance.now()-last>=12||done===stop){
      progress(Math.floor(100*(done-begin)/(stop-begin)),count);
      await yieldTask();
      last=performance.now();
    }
  }
  check();
  if(skip)throw Error('未完整读取匹配内容，未应用更改');
  return {changes,count,found,caret};
}
