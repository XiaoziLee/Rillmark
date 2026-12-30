// No scan starts on load or scrolling. The outline and explicitly expanded
// TOCs share one resumable scan, paused when its last observer leaves.
const headingIndex = (() => {
  const observers = new Map(), pending = new Map();
  let cache, serial = 0, timer;
  const normalize = value => value.trim().normalize().toLowerCase();
  const virtual = () => state.large || state.dense;

  function create(filter = '') {
    return {
      rows: [], count:sectionNumbers.counter(), units: 0, next: 0, filter,
      scanner:syntaxFeatures.writingTitles?{writingTitles:true}:undefined,
      total: state.large ? Math.ceil(fileInfo.size / PAGE) : state.text.length,
      snapshot: state.large ? null : state.text,
      limited: false, done: false, running: false, error: ''
    };
  }

  function accept(info) {
    const entry = pending.get(info.id);
    if (!entry) return;
    pending.delete(info.id);
    if (info.documentId !== documentId || entry.documentId !== documentId)
      entry.reject(Error('文档已切换'));
    else if (info.message) entry.reject(Error(info.message));
    else entry.resolve(info);
  }

  function nativeBatch(job) {
    const id = ++serial, first = job.next;
    const count = Math.min(first ? 128 : 4, job.total - first);
    const patches = [];
    for (let page = first; page < first + count; page++) {
      const edit = pageEdits.get(page);
      if (edit) patches.push({page, original: edit.original, text: edit.text});
    }
    return new Promise((resolve, reject) => {
      pending.set(id, {documentId, resolve, reject});
      try { send('readHeadings', {id, first, count, patches, scanner: job.scanner}); }
      catch (e) { pending.delete(id); reject(e); }
    });
  }

  async function batch(job,valid=()=>cache===job) {
    if (state.large && desktop) return nativeBatch(job);
    if (!state.large) {
      // One ordinary dense document is already resident. Slice it without
      // splitting a surrogate pair and retain its global UTF-16 positions.
      let next = Math.min(job.next + PAGE, job.total);
      if (/[\udc00-\udfff]/.test(job.snapshot.charAt(next))) next--;
      return {...call({op:'scanHeadings', scanner:job.scanner, base:job.next,
        text:job.snapshot.slice(job.next,next), last:next === job.total}), next};
    }
    const pieces = await flow.store.fetch(job.next, Math.min(4, job.total - job.next));
    if (!valid()) return;
    let scanner = job.scanner, next = job.next;
    const headings = [];
    for (const piece of pieces) {
      const page = piece.page, text = pageEdits.get(page)?.text ?? piece.text;
      const result = call({op:'scanHeadings', page, scanner, text, last:page + 1 === job.total});
      for (const row of result.headings) headings.push(row);
      scanner = result.scanner;
      next = page + 1;
      if (headings.length > 1024) break;
    }
    return {scanner, headings, next};
  }

  const parser = new DOMParser();
  function title(source) {
    if (!source) return '无标题';
    if (!/[\\*_~`!<>&[$]/.test(source)) return source;
    // Parse only the candidate title. The detached document contributes
    // plain text and image alt text; it never becomes live markup.
    const rendered = call({op:'render', text:'# ' + source, inline:state.inline});
    const el = parser.parseFromString(rendered[0]?.html || '', 'text/html').body;
    for (const image of el.querySelectorAll('img')) image.replaceWith(image.alt);
    return el.textContent.trim() || '无标题';
  }

  function observed() {
    for (const owner of observers.keys()) if (!owner.isConnected) observers.delete(owner);
    return observers.size > 0;
  }
  function publish(job) {
    if (job !== cache || !observed()) return;
    for (const notify of observers.values()) notify(job);
  }
  const yieldFrame = () => new Promise(resolve => setTimeout(resolve, 0));
  async function pump(job) {
    if (!job || job.running || job.done || job.error || job !== cache || !observed()) return;
    job.running = true;
    try {
      while (job === cache && observed() && job.next < job.total) {
        const reply = await batch(job);
        if (job !== cache) return;
        if (!reply || reply.next <= job.next || reply.next > job.total)
          throw Error('大纲索引未能继续');
        let slice = performance.now();
        for (const row of reply.headings) {
          const caption = title(row.source), key = normalize(caption);
          const number=job.count(row.level);
          if (!job.filter || key.includes(job.filter)) {
            job.rows.push({page:row.page, offset:row.offset, level:row.level, title:caption, key, number});
            job.units += caption.length;
            // Limit memory even in an adversarial file of tiny headings.
            // A narrower query can rescan beyond this prefix.
            if (job.rows.length >= 20000 || job.units >= 2 * 1024 * 1024) {
              job.limited = true;
              break;
            }
          }
          if (performance.now() - slice > 8) {
            await yieldFrame();
            if (job !== cache) return;
            slice = performance.now();
          }
        }
        job.scanner = reply.scanner;
        job.next = reply.next;
        job.done = job.limited || job.next === job.total;
        publish(job);
        if (job.done) break;
        await yieldFrame();
      }
    } catch (e) {
      job.error = e.message || '无法扫描标题';
      publish(job);
    } finally { job.running = false; }
  }

  // A consumer that needs a complete boundary beyond the shared outline's
  // memory ceiling gets a private cursor, never a second retained outline.
  async function scanRows(valid,visit,progress){
    const scan=create();
    let index=0;
    while(valid()&&scan.next<scan.total){
      const reply=await batch(scan,valid);
      if(!valid())return;
      if(!reply||reply.next<=scan.next||reply.next>scan.total)throw Error('无法继续读取标题');
      let slice=performance.now();
      for(const source of reply.headings){
        const caption=title(source.source);
        if(visit({page:source.page,offset:source.offset,level:source.level,
          title:caption,key:normalize(caption)},index++)===false)return;
        if(performance.now()-slice>8){
          await yieldFrame();
          if(!valid())return;
          slice=performance.now();
        }
      }
      scan.scanner=reply.scanner;
      scan.next=reply.next;
      progress(scan.next,scan.total);
      await yieldFrame();
    }
  }

  function watch(owner, notify) {
    observed();
    observers.set(owner, notify);
    if (!cache || cache.error || cache.filter) cache = create();
    notify(cache);
    void pump(cache);
    return () => observers.delete(owner);
  }
  function narrow(query) {
    if (!cache || !(cache.limited || cache.filter) || query === cache.filter) return;
    cache = create(query);
    publish(cache);
    void pump(cache);
  }
  function invalidate(reset = false) {
    clearTimeout(timer);
    for (const entry of pending.values()) entry.reject(Error('文档内容已变更'));
    pending.clear();
    cache = null;
    if (reset) observers.clear();
    if (!observed() || !virtual()) return;
    cache = create();
    publish(cache);
    timer = setTimeout(() => pump(cache), 200);
  }
  hooks.start.push(() => {
    pageReset.push(() => invalidate(true));
    pageChanged.push(() => invalidate());
    hooks.status.push(() => {
      if (cache?.snapshot != null && cache.snapshot !== state.text) invalidate();
    });
  });

  async function jump(row) {
    if (!virtual() || !flow.store || composing || pageBusy) return;
    const moved = await flow.jump({page:row.page,offset:row.offset}, undefined, false);
    if (!moved || !flow.store) return;
    const start = flow.store.local(row);
    const target = blocks.find(b => b.kind === 'heading' && b.start === start)
      || blocks.find(b => b.start <= start && start < b.end);
    if (!target?.node?.isConnected) return;
    state.caret = start;
    target.node.tabIndex = -1;
    target.node.focus({preventScroll:true});
    target.node.scrollIntoView({block:'start'});
  }
  return {watch, jump, accept, virtual, normalize, narrow, scanRows};
})();
