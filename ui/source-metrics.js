// Continuation state for each measured range. Large documents keep at most
// 32K regular checkpoints per series, never a list of every line or word.
const sourceMetrics = (() => {
  const empty = () => ({words:0, characters:0, graphemes:0, bytes:0, breaks:0, inside:false});
  const metrics = new Map(), lines = new Map(), pending = new Map();
  let serial = 0, revision = 0, snapshot, total, stride;

  function cancel() {
    revision++;
    for (const entry of pending.values()) entry.reject(Error('统计已取消'));
    pending.clear();
  }
  function reset() {
    cancel();
    snapshot = undefined;
    for (const map of [metrics, lines]) { map.clear(); map.set(0, empty()); }
  }
  function sync() {
    const source = state.large ? fileInfo : state.text;
    if (snapshot === source) return;
    reset();
    snapshot = source;
    total = state.large ? Math.ceil(fileInfo.size / PAGE) : state.text.length;
    stride = Math.max(1, Math.ceil(total / 32768));
  }
  function invalidate(change) {
    if (!change?.changes?.length) return reset();
    cancel();
    const first = change.changes.reduce((n,edit)=>Math.min(n,edit.page),Infinity);
    for (const map of [metrics,lines]) {
      for (const page of map.keys()) if (page > first) map.delete(page);
    }
  }
  hooks.start.push(() => {
    pageReset.push(reset);
    pageChanged.push(invalidate);
  });

  function accept(info) {
    const entry = pending.get(info.id);
    if (!entry) return;
    pending.delete(info.id);
    if (info.documentId !== documentId || entry.documentId !== documentId)
      entry.reject(Error('文档已切换'));
    else if (info.message) entry.reject(Error(info.message));
    else entry.resolve(info.pages);
  }
  function nativeBatch(first, count, seed, linesOnly) {
    const id = ++serial, patches = [];
    for (let page = first; page < first + count; page++) {
      const edit = pageEdits.get(page);
      if (edit) patches.push({page, text:edit.text, original:edit.original});
    }
    return new Promise((resolve,reject) => {
      pending.set(id,{documentId,resolve,reject});
      try { send('readMetrics',{id,first,count,metrics:seed,linesOnly,patches}); }
      catch (err) { pending.delete(id); reject(err); }
    });
  }
  async function batch(first, seed, linesOnly, token) {
    if (!state.large) {
      let next = Math.min(first + PAGE, total);
      if (/[\udc00-\udfff]/.test(snapshot.charAt(next))) next--;
      // This snapshot is already normalized and has no storage BOM.
      const row = call({op:'scanMetrics',page:first+1,metrics:seed,
        text:snapshot.slice(first,next),linesOnly});
      return [[next,row]];
    }
    const count = Math.min(total-first, desktop ? first ? 128 : 4 : 4);
    if (desktop) {
      const rows = await nativeBatch(first,count,seed,linesOnly);
      if (rows?.length !== count) throw Error('未能完整读取统计数据');
      return rows.map((row,i) => [first+i+1,row]);
    }
    const pieces = await flow.store.fetch(first,count);
    if (token !== revision) return [];
    return pieces.map(piece => {
      const {page} = piece, text = pageEdits.get(page)?.text ?? piece.text;
      seed = call({op:'scanMetrics',page,text,linesOnly,metrics:seed});
      return [page+1,seed];
    });
  }
  function nearest(index, before = Infinity) {
    let first = 0;
    for (const [page,row] of index) if (row.breaks < before && page > first) first = page;
    return first;
  }
  async function read(progress, target = Infinity) {
    sync();
    const token = ++revision, linesOnly = target !== Infinity;
    const index = linesOnly ? lines : metrics;
    let first = nearest(index,target), current = index.get(first);
    while (first < total) {
      const rows = await batch(first,current,linesOnly,token);
      if (token !== revision) throw Error('文档内容已变更');
      for (const [next,row] of rows) {
        if (!state.large || next === total || next % stride === 0) {
          lines.set(next,row);
          if (!linesOnly) metrics.set(next,row);
        }
        if (row.breaks >= target) return {page:first, skip:target-current.breaks};
        first = next;
        current = row;
      }
      progress(Math.floor(first * 100 / total),current);
      if (first < total) await new Promise(resolve => setTimeout(resolve,0));
      if (token !== revision) throw Error('统计已取消');
    }
    return {counts:current};
  }
  async function locate(line, progress) {
    if (!Number.isSafeInteger(line) || line <= 0) throw Error('请输入大于零的整数行号');
    if (line === 1) return {page:0,offset:0};
    const target = line - 1;
    sync();
    let page = 0, skip = target, text = state.text;
    if (state.large) {
      const before = nearest(lines,target);
      const next = lines.get(before + 1);
      if (next && next.breaks >= target) {
        page = before;
        skip = target - lines.get(before).breaks;
      } else {
        const result = await read(progress,target);
        if (result.counts) throw Error('文档只有 '+(result.counts.breaks+1).toLocaleString('zh-CN')+' 行');
        page = result.page;
        skip = result.skip;
      }
      const token = revision;
      const [piece] = await flow.store.fetch(page,1);
      if (token !== revision) throw Error('文档内容已变更');
      text = pagePlain(pageEdits.get(page)?.text ?? piece.text,page);
    }
    let offset = 0;
    const token = revision;
    for (let n = 0; n < skip; n++) {
      const end = text.indexOf('\n',offset);
      if (end < 0) {
        if (state.large) throw Error('文档内容已变更，请重新定位');
        throw Error('文档只有 '+(n+1).toLocaleString('zh-CN')+' 行');
      }
      offset = end + 1;
      if (n && n % 65536 === 0) {
        await new Promise(resolve => setTimeout(resolve,0));
        if (token !== revision) throw Error('文档内容已变更');
      }
    }
    // At an exact page edge the caret belongs to the first following
    // non-empty piece. Entire source pages may have been deleted by an edit.
    if (state.large && offset === text.length && page < total - 1) {
      do { page++; } while (page < total - 1 && pageEdits.get(page)?.text === '');
      offset = 0;
    }
    return {page,offset};
  }
  function countBreaks(text, end) {
    let count = 0;
    for (let i = text.indexOf('\n'); i !== -1 && i < end; i = text.indexOf('\n',i+1)) count++;
    return count;
  }
  function currentLine() {
    if (!state.large) {
      const at = active?.field ? active.start + active.field.selectionStart
        : state.dense && flow.store ? flow.cursor().offset : state.caret;
      return 1 + countBreaks(state.text,at);
    }
    if (!flow.store) return;
    sync();
    const point = flow.cursor(), pieces = flow.store.pieces;
    for (let i = point.page - pieces[0].page; i >= 0; i--) {
      const page = pieces[i].page;
      const start = lines.has(page) ? lines.get(page).breaks+1 : flow.cachedContext(page)?.line;
      if (start != null) {
        return start + countBreaks(state.text.slice(pieces[i].start,flow.store.local(point)),Infinity);
      }
    }
  }
  function counts() {
    sync();
    return metrics.get(total);
  }
  return {read, locate, cancel, accept, counts, currentLine};
})();
