// TeX sees one document, while Markdown continues to parse individual
// complete fragments. Only formula source travels from pass one to pass two.
let nextEquationExport=0;
function streamEquations(inline,syntax,references){
  const page=++nextEquationExport,tags=equationTags,before=[];
  let units=0,size=0,cursor=0,ready=false;
  const archive=(action,start=0,math)=>call({op:'mathArchive',action,page,start,math,inline,syntax,tags});
  const plain=text=>call({op:'render',text,inline,syntax,tags,references:ready?references.select(text):undefined});
  function collect(text){
    const positions=new Map();
    if(!mathCandidate(text,inline))return positions;
    const [items]=call({op:'mathRuns',inline,syntax,math:{runs:[text],scan:true}});
    for(const [offset,source,display] of items){
      if(before.length>=16384||(units+=source.length)>2097152)
        throw Error('导出超过 16,384 个公式或公式过长，请改用分章打印');
      if(!positions.has(offset))positions.set(offset,before.length);
      before.push([source,display]);
    }
    return positions;
  }
  function prepare(){
    if(ready)return;
    if(before.length)size=archive('prepare',0,{before});
    before.length=0;
    ready=true;
  }
  function render(text,at){
    if(!ready||!size||!mathCandidate(text,inline))return plain(text);
    const answer=archive('render',at??cursor,{runs:[text],references:references.select(text)});
    if(at==null)cursor=answer.next;
    return answer.blocks;
  }
  let known;
  function links(root){
    if(size)projectMathLinks(root,known??=new Set(archive('targets')));
  }
  function release(){
    known=null;
    if(size)archive('clear');
    size=0;
    before.length=0;
  }
  function finish(){
    if(cursor!==size)throw Error('导出时公式数量已变化，请重试');
    release();
  }
  return {collect,links,prepare,render,plain,release,finish};
}
