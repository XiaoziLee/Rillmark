// An inline TOC is a projection of the current document. Its Markdown remains
// the original [toc] paragraph, even after a heading is moved or renamed.
const projectContents = (() => {
  const views = new WeakMap();
  function isMarker(source, block) {
    return block.kind === 'paragraph' &&
      /^\[toc\]$/i.test(source.slice(block.start, block.end).trim()) &&
      !/<a\b/i.test(block.html); // An explicit link reference takes precedence.
  }
  function titles(source) {
    const parser = new DOMParser();
    const entries = [];
    for (const block of source) {
      if (block.kind !== 'heading') continue;
      const heading = parser.parseFromString(block.html, 'text/html').body.firstElementChild;
      if (!heading || !/^H[1-6]$/.test(heading.tagName)) continue;
      for (const image of heading.querySelectorAll('img')) image.replaceWith(image.alt);
      entries.push({block, level: Number(heading.tagName[1]), title: heading.textContent.trim() || '无标题'});
    }
    return entries;
  }

  function jump(start) {
    if (state.large || state.raw) return;
    if (active) draw();
    const target = blocks.find(block => block.kind === 'heading' && block.start === start);
    if (!target?.node?.isConnected) return;
    state.caret = target.start;
    target.node.tabIndex = -1;
    target.node.focus({preventScroll:true});
    target.node.scrollIntoView({block:'start'});
  }

  function paint(toc, entries, number) {
    if (!entries.length) {
      toc.textContent = '目录 · 添加标题后自动显示';
      return;
    }
    // Repeated markers must not turn thousands of headings into millions
    // of DOM nodes. The outline remains available for these documents.
    if (entries.length * number > 12000) {
      toc.textContent = '目录过长，请用大纲跳转';
      return;
    }
    const links = document.createDocumentFragment();
    const count=sectionNumbers.counter();
    for (const {block, level, title} of entries) {
      const link = document.createElement('button');
      link.type = 'button';
      link.dataset.level = level;
      sectionNumbers.stamp(link,count(level));
      link.textContent = title;
      link.style.setProperty('--indent', level - 1);
      link.addEventListener('click', event => {
        event.stopPropagation();
        jump(block.start);
      });
      links.append(link);
    }
    toc.replaceChildren(links);
  }

  // Mounting the marker is strictly local. Only expanding it subscribes to
  // the full outline, and scrolling it away will release the subscription.
  function virtualToc(toc) {
    const chunk = 64;
    let stop, data, first = 0;
    const control = (name, action) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.textContent = name;
      el.style.setProperty('--indent', 0);
      el.onclick = event => { event.stopPropagation(); action(); };
      return el;
    };
    const toggle = control('展开文档目录', () => {
      if (stop) {
        stop(); stop = data = null;
        toggle.textContent = '展开文档目录';
        toggle.setAttribute('aria-expanded','false');
        toc.replaceChildren(toggle);
        return;
      }
      first = 0;
      toggle.setAttribute('aria-expanded','true');
      toggle.textContent = '收起文档目录';
      toc.append(links, paging, note);
      stop = headingIndex.watch(toc, render);
    });
    toggle.setAttribute('aria-expanded','false');
    const links = document.createElement('div');
    links.className = 'toc-targets';
    const note = document.createElement('div');
    note.setAttribute('role','status');
    const paging = document.createElement('div');
    paging.className = 'toc-paging';
    const previous = control('上一组', () => { first -= chunk; render(data); links.scrollTop = 0; });
    const next = control('下一组', () => { first += chunk; render(data); links.scrollTop = 0; });
    paging.append(previous,next);
    function render(job) {
      data = job;
      if (first >= job.rows.length) first = 0;
      const rows = job.filter ? [] : job.rows.slice(first, first + chunk);
      rows.forEach((row,i) => {
        if (links.children[i]?.row === row) return;
        const link = control(row.title, () => void headingIndex.jump(row));
        link.row = row;
        link.dataset.level = row.level;
        sectionNumbers.stamp(link,row.number);
        link.style.setProperty('--indent', row.level - 1);
        if (links.children[i]) links.children[i].replaceWith(link);
        else links.append(link);
      });
      while (links.children.length > rows.length) links.lastElementChild.remove();
      paging.hidden = !!job.filter || job.rows.length <= chunk;
      previous.disabled = !first;
      next.disabled = first + chunk >= job.rows.length;
      note.textContent = job.error || (job.filter || job.limited ? '标题较多，可在大纲中筛选'
        : !job.done ? '正在扫描标题 · ' + Math.floor(job.next * 100 / Math.max(1,job.total)) + '%'
        : rows.length ? '' : '文档中还没有标题');
    }
    toc.append(toggle);
  }

  hooks.mount.push((node, block) => {
    if (state.raw || !isMarker(state.text, block)) return;
    const toc = document.createElement('div');
    toc.className = 'doc-toc';
    toc.setAttribute('role', 'navigation');
    toc.setAttribute('aria-label', '文档目录');
    if (headingIndex.virtual()) {
      virtualToc(toc);
      node.replaceChildren(toc);
      return;
    }
    let view = views.get(blocks);
    if (!view) {
      view = {entries: titles(blocks), tocs: []};
      views.set(blocks, view);
    }
    view.tocs.push(toc);
    paint(toc, view.entries, view.tocs.length);
    node.replaceChildren(toc);
  });

  function commitHeading(block) {
    const view=views.get(blocks);
    if(!view)return;
    // The live preview used a temporary parser range. Reconnect links
    // to the document block so later edits move their jump targets.
    const entry=view.entries.find(e=>e.block===block);
    if(entry)Object.assign(entry,titles([block])[0]);
    view.tocs.forEach((toc,i)=>paint(toc,view.entries,i+1));
  }

  hooks.update.push(field => {
    const view = views.get(blocks);
    if (!view || headingIndex.virtual() || state.raw || composing || field !== active?.field) return;
    // The initial activation is already represented by the mounted snapshot.
    if (view.owner !== active.block) {
      view.owner = active.block;
      view.draft = field.value;
      view.hasDraftTitle = false;
      return;
    }
    if (view.draft === field.value) return;
    view.draft = field.value;
    if (!view.hasDraftTitle && active.block.kind !== 'heading'
        && !/^ {0,3}(?:#{1,6}(?:[ \t]|$)|[-=]+[ \t]*$)/m.test(field.value)) return;
    // Only reparse the edited block. The editor maintains all other source
    // offsets as text changes. Never call draw() from a render/update hook.
    const draft = titles(call({op:'render',text:field.value,inline:state.inline}));
    for (const entry of draft) {
      // Undo can finish an edit without a reader remount. Bind the
      // original heading to its live offset even during this preview.
      if (entry.block.start === 0 && active.block.kind === 'heading') entry.block = active.block;
      else entry.block.start += active.start;
    }
    view.hasDraftTitle = draft.length > 0;
    const entries = view.entries.filter(entry => entry.block !== active.block)
      .concat(draft).sort((a,b) => a.block.start - b.block.start);
    view.tocs.forEach((toc, i) => paint(toc, entries, i + 1));
  });

  hooks.start.push(() => button('#tools', '目录', '插入文档目录 [toc]', () => {
    if (pageBusy || switching || composing || state.readOnly || streamSelection.rejectCommand()) return;
    // In preview with no active block, insert near the top but leave a YAML
    // header first. In source, never overwrite the user's selected text.
    const top = blocks[0]?.kind === 'metadata' ? blocks[0].end : 0;
    const virtual = headingIndex.virtual();
    const cursor = virtual ? flow.store.local(flow.cursor(true)) : 0;
    const at = state.raw ? virtual ? cursor : active.field.selectionEnd
      : blockInsertionPoint(virtual ? Math.max(top,cursor) : top);
    if(at==null)return;
    const before = state.text.slice(Math.max(0, at - 2), at);
    const after = state.text.slice(at, at + 2);
    const first = !state.large || flow.store.pieces[0].page === 0;
    const last = !state.large || flow.store.pieces.at(-1).page === flow.store.total - 1;
    const prefix = (!before && first) || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
    const suffix = (!after && last) || after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
    replaceRange(at, at, prefix + '[toc]' + suffix);
    draw(state.raw ? at + prefix.length + 5 : null);
  }, 'insert-toc'));

  // Operate only on the exporter's fresh render, never the editable blocks.
  // Native fragment links work offline and survive HTML without CSS or JS.
  function project(source, rendered) {
    const markers = rendered.filter(block => isMarker(source, block));
    if (!markers.length) return;
    const entries = titles(rendered);
    if (entries.length * markers.length > 12000) throw new Error('目录项目过多，请减少重复的目录标记');
    const html=links(entries);
    for(const marker of markers)marker.html=html;
  }
  function links(entries){
    const root = document.createElement('div');
    root.className = 'doc-toc';
    root.setAttribute('role', 'navigation');
    root.setAttribute('aria-label', '文档目录');
    const path = [{level:0, owner:root}];
    const fragment = document.createElement('template');
    entries.forEach(({block, level, title}, index) => {
      // Derive the destination from the ordinal, not user-supplied text.
      const id = 'rm-section-' + (index + 1);
      if(block){
        fragment.innerHTML = block.html;
        fragment.content.firstElementChild.id = id;
        block.html = fragment.innerHTML;
      }
      while (path.at(-1).level >= level) path.pop();
      const parent = path.at(-1);
      if (!parent.children) {
        parent.children = document.createElement('ul');
        parent.owner.append(parent.children);
      }
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.setAttribute('href', '#' + id);
      link.textContent = title;
      item.append(link);
      parent.children.append(item);
      path.push({level, owner:item});
    });
    return entries.length ? root.outerHTML : '';
  }
  return Object.assign(project,{isMarker,links,commitHeading});
})();
