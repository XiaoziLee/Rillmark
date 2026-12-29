// Personal entries are separate from the selected UTF-8 list. Neither is
// forwarded to the OS spelling service or attached to the Markdown.
function wordList(storage){
  const baseKey='rillmark.proof.words',personalKey='rillmark.proof.learned';
  const cap=2*1024*1024,limit=200000;
  let original=new Map(),personal=new Map(),byLength,remember=false;
  const fold=s=>s.normalize('NFC').replaceAll('’',"'").toLowerCase();
  const valid=s=>s.length<=64&&/^\p{Script=Latin}[\p{Script=Latin}\p{M}]*(?:['’]\p{Script=Latin}[\p{Script=Latin}\p{M}]*)*$/u.test(s);
  function parse(text,max){
    if(typeof text!=='string'||text.length>cap)throw Error('词表过大');
    const result=new Map();
    for(const line of text.split(/\r\n?|\n/)){
      const term=line.trim();
      if(!term)continue;
      if(!valid(term))throw Error('需要 UTF-8 纯文本，每行一个拉丁字母单词，最多 64 个字符');
      result.set(fold(term),term);
      if(result.size>max)throw Error('词条超过 '+max+' 个');
    }
    return result;
  }
  try{
    original=parse(storage().getItem(baseKey)||'',limit);
    remember=!!original.size;
  }catch{}
  try{personal=parse(storage().getItem(personalKey)||'',2048)}catch{}
  function persist(key,items){
    try{
      if(items.size)storage().setItem(key,[...items.values()].join('\n'));
      else storage().removeItem(key);
      return true;
    }catch{return false}
  }
  function use(text){
    const next=parse(text,limit);
    if(!next.size)throw Error('词表没有单词');
    original=next;byLength=null;
    if(!remember)return true;
    remember=persist(baseKey,original);
    if(!remember)persist(baseKey,new Map());
    return remember;
  }
  function clear(){
    original=new Map();remember=false;byLength=null;
    return persist(baseKey,original);
  }
  function save(keep){
    if(!persist(baseKey,keep?original:new Map()))return false;
    remember=keep;return true;
  }
  function learn(s){
    if(!valid(s))throw Error('此词条无法加入个人词典');
    if(personal.size>=2048)throw Error('个人词典已满，请先移除不需要的词条');
    personal.set(fold(s),s);byLength=null;return persist(personalKey,personal);
  }
  function forget(s){
    personal.delete(fold(s));byLength=null;return persist(personalKey,personal);
  }
  function near(a,b){
    if(a.length<b.length)[a,b]=[b,a];
    if(a.length>b.length+1||a===b)return false;
    let i=0;
    while(i<b.length&&a[i]===b[i])i++;
    if(a.length!==b.length)return a.slice(i+1)===b.slice(i);
    return a.slice(i+1)===b.slice(i+1)||
      a[i]===b[i+1]&&a[i+1]===b[i]&&a.slice(i+2)===b.slice(i+2);
  }
  function suggest(s){
    if(!byLength){
      byLength=new Map();
      for(const group of [personal,original]){
        for(const key of group.keys()){
          if(!byLength.has(key.length))byLength.set(key.length,[]);
          byLength.get(key.length).push(key);
        }
      }
    }
    const key=fold(s),out=new Set();
    for(const len of [key.length,key.length-1,key.length+1]){
      for(const other of byLength.get(len)||[]){
        if(!near(key,other))continue;
        const value=personal.get(other)||original.get(other);
        out.add(s.toUpperCase()===s?value.toUpperCase():
          /^\p{Lu}/u.test(s)?value[0].toUpperCase()+value.slice(1):value);
        if(out.size>=6)return [...out];
      }
    }
    return [...out];
  }
  return {fold,valid,use,save,learn,forget,clear,suggest,entries:()=>[...personal.values()].sort(),
    size:()=>original.size,stored:()=>remember,known:s=>original.has(fold(s))||personal.has(fold(s))};
}
