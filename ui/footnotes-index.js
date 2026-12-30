// A resumable prefix scan, started by a footnote interaction. Keep only note
// locations, short previews, and the pages needed for the next seam. Never
// bind the scan window to the editor or send the complete file over IPC.
const footnoteIndex=(()=>{
  let job;
  const same=(a,b)=>a?.page===b?.page && a?.offset===b?.offset;
  const before=(a,b)=>a.page<b.page || (a.page===b.page && a.offset<b.offset);
  function invalidate(){job=null;}
  function fresh(){
    return {
      store:flow.store,snapshot:state.large?null:state.text,inline:state.inline,
      records:new Map(),next:0,part:0,number:0,count:0,units:0,done:false
    };
  }
  function valid(scan){
    return scan && job===scan && scan.store===flow.store && scan.inline===state.inline &&
      (state.large ? scan.snapshot===null : state.dense && scan.snapshot===state.text);
  }
  async function take(scan) {
    const part=scan.part;
    let raw,source,base,page;
    if (scan.snapshot===null) {
      if (part>=scan.store.total) return null;
      const [entry]=await scan.store.fetch(part,1);
      if (!valid(scan)) return null;
      raw=pageEdits.get(part)?.text ?? entry.text;
      source=pagePlain(raw,part);
      base=0;
      page=part;
    } else {
      const text=scan.snapshot;
      if (scan.next>=text.length) return null;
      base=scan.next;
      scan.next=Math.min(base+PAGE,text.length);
      if (/[\udc00-\udfff]/.test(text.charAt(scan.next))) scan.next--;
      source=raw=text.slice(base,scan.next);
      page=0;
    }
    const {pages,cursor}=call({op:'scanContext',cursor:scan.cursor,pages:[{page:part,text:raw}]});
    scan.part++;
    scan.cursor=cursor;
    return {source,base,page,meta:pages[0]};
  }
  async function advance(scan) {
    const current=scan.current||await take(scan);
    if (!valid(scan) || !current) return;
    const next=await take(scan);
    if (!valid(scan)) return;
    const {source,page,base}=current;
    if (source.includes('[^') || source.endsWith('[') && next?.source.startsWith('^')) {
      const prior=scan.previous?.source||'';
      let extra=next?.source.slice(0,4096)||'';
      if (/[\ud800-\udbff]/.test(extra.at(-1))) extra=extra.slice(0,-1);
      const rows=call({op:'scanNotes',text:prior+source+extra,last:!next,
        meta:scan.previous?.meta||current.meta,inline:scan.inline});
      for (const row of rows) {
        const at=row.offset-prior.length;
        if (at<0 || at>=source.length) continue;
        const key=row.label.toLowerCase();
        const entry=scan.records.get(key)||{refs:[]};
        const point={page,offset:base+at};
        if (row.definition) {
          entry.definition??={...point,excerpt:row.excerpt?.trim()||'（空脚注）'};
        } else {
          entry.number??=++scan.number;
          entry.refs.push(point);
        }
        scan.records.set(key,entry);
        scan.units+=key.length+(row.excerpt?.length||0);
        if (++scan.count>50000 || scan.units>2*1024*1024) throw Error('脚注索引超出容量');
      }
    }
    scan.through={page,offset:base+source.length};
    scan.previous=current;
    scan.current=next;
    scan.done=!next;
    if (scan.done) scan.previous=null;
    // Yield between pages so that Esc, scroll and document changes can cancel.
    if (!scan.done) await new Promise(resolve=>setTimeout(resolve,0));
  }
  async function lookup(key,point,alive,more=false,preview=false) {
    if (!valid(job)) job=fresh();
    const scan=job;
    // One lookahead page is read for seams. A stationary pointer over
    // a missing note must not quietly read the rest of a multi-GiB file.
    const limit=preview&&state.large&&desktop&&window.__rillMac===true?scan.part+16:Infinity;
    const old=scan.records.get(key)?.refs.length||0;
    while (valid(scan) && alive()) {
      const entry=scan.records.get(key);
      if (scan.done || preview&&entry?.definition || (more ? entry?.refs.length>old :
          entry?.definition && scan.through && before(point,scan.through))) {
        return {entry,done:scan.done};
      }
      if(scan.part>=limit)return {entry,partial:true};
      try {
        scan.pending??=advance(scan).finally(()=>{scan.pending=null;});
        await scan.pending;
      } catch (error) {
        if (valid(scan)) {
          invalidate();
          if (alive()) notify('无法读取脚注 · '+error.message);
        }
        return;
      }
    }
  }
  hooks.start.push(()=>{
    pageReset.push(invalidate);
    pageChanged.push(invalidate);
    hooks.changes.push(invalidate);
    hooks.status.push(()=>{if (job && !valid(job)) invalidate();});
  });
  return {same,lookup,get:key=>valid(job)?job.records.get(key):null,
    get done(){return valid(job)&&job.done;}};
})();
