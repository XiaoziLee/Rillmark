// The editor's MathML contains inert data-equation attributes. Only
// independently exported pages receive real, document-local fragment links.
function mathTargets(root){
  const targets=new Set(),duplicates=new Set();
  for(const element of root.querySelectorAll('[id^="rm-eq-"]')){
    if(targets.has(element.id))duplicates.add(element.id);
    targets.add(element.id);
  }
  for(const id of duplicates)targets.delete(id);
  return targets;
}
function projectMathLinks(root,targets){
  const links=root.querySelectorAll('a[data-equation]');
  if(!links.length)return;
  targets??=mathTargets(root);
  for(const link of links){
    const fragment=link.getAttribute('data-equation');
    if(!/^#rm-eq-[\p{L}\p{N}_.:-]{1,1024}$/u.test(fragment)||
        !targets.has(fragment.slice(1))||link.textContent.includes('??'))continue;
    link.removeAttribute('data-equation');
    link.setAttribute('href',fragment);
    link.setAttribute('data-equation',fragment);
  }
}

// A resolved reference necessarily had its defining label in the TeX
// context. Reuse those snippets and parse only the nearby group of runs.
// This never opens a file or scans unrelated pages on a click.
function mathLinkPoint(id,source){
  const cache=mathWindow;
  if(!cache||!liveMathWindow(cache)||!cache.parts)return;
  const {store,parts,local,text,inline,tags}=cache;
  const {before,after}=mathSurroundings(store);
  const positions=before.map(item=>formulaOrigins.get(item));
  const nearby=parts.findIndex(run=>run.start<=source&&source<run.end);
  if(nearby<0)return;
  const start=Math.floor(nearby/mathBatch)*mathBatch;
  const runs=parts.slice(start,start+mathBatch);
  const indexed=call({op:'mathRuns',inline,math:{scan:true,runs:runs.map(row=>text.slice(row.start,row.end))},
    syntax:{...syntaxFeatures,fragment:true}});
  const count=Math.max(start+runs.length,local?.rows.length??0);
  for(let i=0;i<count;i++){
    const group=indexed[i-start];
    if(group){
      for(const [pos,tex,block] of group){
        before.push([tex,block]);
        positions.push(store.point(parts[i].start+pos));
      }
    }else{
      for(const entry of local?.rows[i]?.formulas??[]){
        before.push(entry);
        positions.push(store.point(formulaOrigins.get(entry).local));
      }
    }
  }
  for(const entry of after){
    before.push(entry);
    positions.push(formulaOrigins.get(entry));
  }
  const targets=call({op:'mathArchive',action:'locate',math:{before},inline,tags,syntax:syntaxFeatures});
  return positions[targets[id]];
}
