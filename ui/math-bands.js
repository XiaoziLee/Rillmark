// A dense document can have thousands of formulas in one in-memory window.
// Render small groups near the requested run. Scan intervening groups only
// on a seek, or while a displayed formula still has an unresolved label.
const mathBatch=8;
function prepareMathGroups(cache,parts){
  cache.parts=parts;
  if(parts.length<=mathBatch)return;
  const positions=new Map(parts.map((r,i)=>[r,i]));
  const rows=[];
  const previous=cache.previous;
  // A keystroke in a late formula does not invalidate its preceding TeX.
  if(previous){
    for(const entry of previous.rows){
      const part=parts[rows.length];
      if(!part||part.start!==entry.start||part.end!==entry.end||
          cache.text.slice(part.start,part.end)!==previous.text.slice(entry.start,entry.end))break;
      rows.push(entry);
    }
  }
  cache.previous=null;
  cache.local={positions,rows,text:cache.text,needed:0,count:rows.reduce((n,r)=>n+r.formulas.length,0)};
}
function mathGroupInput(cache,run){
  const {parts,text,store,local}=cache;
  const start=local?Math.floor(local.positions.get(run)/mathBatch)*mathBatch:0;
  const subset=parts.slice(start,start+mathBatch);
  const {before,after}=mathSurroundings(store);
  if(local){
    local.needed=Math.max(local.needed,start);
    const later=[];
    for(const [i,entry] of local.rows.entries()){
      if(i<start)before.push(...entry.formulas);
      else if(i>=start+subset.length)later.push(...entry.formulas);
    }
    after.unshift(...later);
  }
  const runs=subset.map(r=>text.slice(r.start,r.end));
  const references=referenceIndex.select(runs.join('\n'));
  return {subset,runs,before,after,references};
}
function renderMathGroups(cache,run,locate=false,input=mathGroupInput(cache,run)){
  const {parts,inline,tags,local}=cache;
  const {subset,runs,before,after,references}=input;
  const locateRun=locate?subset.indexOf(run):undefined;
  const render=mode=>call({op:'mathRuns',math:{runs,before,after,locate,locateRun,references},inline,tags:mode,syntax:{...syntaxFeatures,fragment:true}});
  const groups=render(tags);
  if(earlierMacMath())reserveMacTags(groups,runs,render);
  if(local&&after.length&&groups.some(group=>group.some(b=>b.html.includes('data-equation=')))){
    // A known later label may already resolve, but its automatic number
    // still depends on the unvisited runs between here and that label.
    local.needed=parts.length;
  }
  cache.groups??=new Map();
  if(local){
    for(const r of cache.groups.keys())if(!r.node?.isConnected)cache.groups.delete(r);
  }
  subset.forEach((r,i)=>{
    // Keep the slot in the refresh set even if only its detached
    // editor view was requested. Never mount its private diagnostics.
    if(i!==locateRun)cache.groups.set(r,groups[i]);
    else if(!cache.groups.has(r))cache.groups.set(r,null);
  });
  if(locate)return groups[locateRun];
}
function scheduleLocalMath(cache){
  const {local,parts,inline,text}=cache;
  if(!local||local.full||!liveMathWindow(cache))return false;
  const next=local.rows.length;
  if(next>=(cache.missing?parts.length:local.needed))return false;
  if(local.timer)return true;
  local.timer=setTimeout(()=>{
    local.timer=null;
    if(!liveMathWindow(cache))return;
    if(composing||pageBusy){scheduleLocalMath(cache);return}
    const subset=parts.slice(next,next+mathBatch);
    const runs=subset.map(r=>text.slice(r.start,r.end));
    const indexed=call({op:'mathRuns',inline,math:{scan:true,runs}});
    let label=false;
    for(const [i,entries] of indexed.entries()){
      const formulas=[];
      for(const [offset,tex,block] of entries){
        if(!block&&!tex.includes('\\'))continue;
        if(++local.count>16384){
          local.full=true;
          notify('公式过多，部分编号和引用可能不完整');
          return;
        }
        if(tex.includes('\\label'))label=true;
        const entry=[tex,block];
        formulaOrigins.set(entry,{local:subset[i].start+offset});
        formulas.push(entry);
      }
      const {start,end}=subset[i];
      local.rows.push({start,end,formulas});
    }
    if((next<local.needed&&local.rows.length>=local.needed)||
      (cache.missing&&(label||local.rows.length===parts.length))){
      refreshMathWindow(cache);
    }else scheduleLocalMath(cache);
  },4);
  return true;
}

// Preserve the renderer's real alignment table while automatic numbers
// are unknown. Empty MathML cells reserve a digit without a provisional
// number in copied text or an actionable link. Resolve explicit TeX tags
// and references with the renderer's own unnumbered mode.
function reserveMacTags(groups,runs,render){
  let explicit;
  const tags=()=>explicit??=render('none');
  for(const [i,group] of groups.entries())for(const [j,b] of group.entries()){
    if(b.html.includes('data-equation=')||b.kind==='math'&&/\\tag\b/.test(runs[i].slice(b.start,b.end))){
      const plain=tags()[i]?.[j];
      if(!plain||plain.start!==b.start||plain.end!==b.end)continue;
      b.html=plain.html.replace(/<a data-equation="#rm-eq-[^"]*">(\(?)\?\?(\)?)<\/a>/g,'$1…$2');
    }else if(b.kind==='math'&&b.html.includes('<mtext>(')){
      b.html=b.html.replace(/(<mtd style="width: 50%;text-align: right;[^>]*>)<mtext>\(\d+\)<\/mtext>/g,
        '$1<mtext class="rm-tag-wait" aria-hidden="true"></mtext>');
    }
  }
}
