// Search exact Markdown source so formatting syntax and links are addressable.
function replacementHelp() {
  return '正则替换中，$0 表示整个匹配，$1 或 $名称 表示捕获组，$$ 表示美元符。$& 会按原样插入。';
}
hooks.start.push(() => {
  const trigger = button('header nav:last-child', '查找', '查找与替换 (⌘F / Ctrl+F)',
    () => session ? close() : open(), 'find-button');
  $('#source').before(trigger);
  trigger.setAttribute('aria-expanded', 'false');

  const panel = document.createElement('section');
  panel.id = 'find-panel';
  panel.setAttribute('role', 'search');
  panel.setAttribute('aria-label', '文稿查找');
  const main = document.createElement('div');
  main.className = 'find-row';
  const message = document.createElement('div');
  message.id = 'find-message';
  message.setAttribute('role', 'status');
  panel.append(main, message);
  const input = (row, name, id) => {
    const el = document.createElement('input');
    el.type = 'search';
    el.autocomplete = 'off';
    el.spellcheck = false;
    el.placeholder = name;
    el.setAttribute('aria-label', name);
    el.id = id;
    row.append(el);
    return el;
  };
  const control = (row, text, label, fn) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.title = label;
    el.setAttribute('aria-label', label);
    el.textContent = text;
    el.onclick = fn;
    row.append(el);
    return el;
  };
  const query = input(main, '查找内容', 'find-query');
  const count = document.createElement('output');
  count.id = 'find-count';
  main.append(count);
  const options = {case_sensitive: false, whole: false, regex: false};
  function option(name, label, title) {
    const el = control(main, label, title, () => {
      options[name] = !options[name];
      el.setAttribute('aria-pressed', String(options[name]));
      find('find');
    });
    el.setAttribute('aria-pressed', 'false');
  }
  option('case_sensitive', 'Aa', '区分大小写');
  option('whole', '整词', '全字匹配');
  option('regex', '.*', '正则表达式');
  control(main, '↑', '上一个', () => find('prev'));
  control(main, '↓', '下一个', () => find('next'));
  control(main, '×', '关闭查找', () => close());
  const edits = document.createElement('div');
  edits.className = 'find-row';
  main.after(edits);
  const replacement = input(edits, '替换为', 'find-value');
  replacement.title = replacementHelp();
  const one = control(edits, '替换', '替换', () => replace(false));
  const all = control(edits, '全部替换', '全部替换', () => replace(true));

  let session, hit, timer;
  const mirror = document.createElement('div');
  mirror.id = 'find-mirror';
  mirror.setAttribute('aria-hidden', 'true');
  // A blurred textarea hides its native selection in some WebViews. This
  // non-interactive overlay uses its measured text geometry for the highlight.
  function reveal(start, end) {
    const field = active.field;
    field.setSelectionRange(start, end);
    const mark = document.createElement('mark');
    mark.textContent = field.value.slice(start, end) || '\u200b';
    field.after(mirror);
    mirror.style.width = field.clientWidth + 'px';
    mirror.style.height = field.clientHeight + 'px';
    mirror.replaceChildren(field.value.slice(0, start), mark, field.value.slice(end));
    const y = mark.getBoundingClientRect().top - mirror.getBoundingClientRect().top + mirror.scrollTop;
    field.scrollTop = y - field.clientHeight / 2;
    mirror.scrollTop = field.scrollTop;
    const top = field.getBoundingClientRect().top + y - field.scrollTop;
    scrollPane.scrollTop += top - scrollPane.getBoundingClientRect().top - scrollPane.clientHeight * .4;
  }
  paper.addEventListener('scroll', e => {
    if (mirror.isConnected && e.target === active?.field) mirror.scrollTop = e.target.scrollTop;
  }, true);
  window.addEventListener('resize', () => {
    if (session && hit && state.raw) reveal(hit.start, hit.end);
  });
  function clear() {
    clearTimeout(timer);
    hit = null;
    mirror.remove();
    mirror.replaceChildren();
    count.textContent = '';
    message.textContent = '';
    one.disabled = all.disabled = true;
  }
  function request(action, start, value = '') {
    const endings = options.regex && (action === 'replace' || action === 'all') ? fileInfo.endings : undefined;
    return call({ op: 'search', text: state.text, action, start, query: query.value, value, endings, ...options });
  }
  function find(action, at = hit?.start ?? active?.field?.selectionStart ?? 0) {
    if (!session || !state.raw || state.large) return;
    clear();
    if (!query.value) return;
    try {
      const result = request(action, at);
      count.textContent = result.total ? result.current + ' / ' + result.total : '无匹配';
      if (result.total) {
        hit = result;
        one.disabled = all.disabled = state.readOnly;
        reveal(hit.start, hit.end);
      }
    } catch (error) {
      message.textContent = error.message;
    }
  }

  function replace(every) {
    if (!session || !hit || !state.raw || state.large || state.readOnly) return;
    const empty = hit.start === hit.end;
    try {
      const result = request(every ? 'all' : 'replace', hit.start, replacement.value);
      if (every && result.text === state.text && (result.endings === undefined || result.endings === fileInfo.endings)) {
        count.textContent = '替换内容未变';
        return;
      }
      // One write, even for replace-all. The editor's standard history hook
      // captures the differing span as one undoable change.
      clear();
      lineEndings.withOrder(result.endings, () => replaceActive(result.text));
      const field = active.field;
      field.value = result.text;
      resize(field);
      field.setSelectionRange(result.start, result.end);
      field.focus({preventScroll:true});
      if (every) {
        count.textContent = '已替换 ' + result.count + ' 处';
      } else {
        find(empty ? 'next' : 'find', result.end);
      }
    } catch (error) {
      message.textContent = error.message;
    }
  }

  function open() {
    if (state.large) return;
    if (!session) {
      const field = active?.field;
      const start = field ? active.start + field.selectionStart : state.caret;
      const end = field ? active.start + field.selectionEnd : start;
      session = {raw:state.raw, text:state.text, start, end, top:scrollPane.scrollTop,
                 direction:field?.selectionDirection, inner:field?.scrollTop, editing:!!active};
      const selected = state.text.slice(start, end);
      if (selected && !selected.includes('\n') && selected.length <= 1024 && !options.regex) query.value = selected;
      if (!state.raw) {
        // A draft textarea may contain a multiline paste across several
        // parsed blocks. Preserve its DOM so cancelling restores that exact
        // selection, even when the parser would split it on a fresh draw.
        if (active && !state.dense) session.view = {active, blocks, nodes: Array.from(paper.children), focus: document.activeElement};
        state.raw = true;
        status();
        draw(start, end, {still:true});
      }
      scrollPane.before(panel);
      document.body.classList.add('finding');
      trigger.setAttribute('aria-expanded', 'true');
      find('find', start);
    }
    query.focus({preventScroll:true});
    query.select();
  }
  function detach() {
    session = null;
    clear();
    panel.remove();
    document.body.classList.remove('finding');
    trigger.setAttribute('aria-expanded', 'false');
  }
  function close() {
    if (!session) return;
    const prior = session;
    const restore = prior.text === state.text && (!hit || prior.start !== prior.end);
    const [start, end] = restore ? [prior.start, prior.end] : selection();
    detach();
    if (!prior.raw) {
      state.raw = false;
      state.caret = start;
      status();
      if (restore && prior.view) {
        active = prior.view.active;
        blocks = prior.view.blocks;
        paper.replaceChildren(...prior.view.nodes);
        if (prior.view.focus?.isConnected) prior.view.focus.focus({preventScroll:true});
        if (active.field) resize(active.field);
      } else if (restore && !prior.editing) draw();
      else draw(start, end, {still:restore});
    }
    const field = active?.field;
    if (field) {
      field.focus({preventScroll:true});
      if (restore) field.setSelectionRange(start - active.start, end - active.start, prior.direction);
    }
    if (restore) {
      scrollPane.scrollTop = prior.top;
      if (field) field.scrollTop = prior.inner || 0;
    }
  }
  query.addEventListener('input', e => {
    clear();
    if (e.isComposing) return;
    const run = () => find('find', session?.text === state.text ? session.start : 0);
    if (state.text.length > 50000) timer = setTimeout(run, 120);
    else run();
  });
  query.addEventListener('compositionend', () => find('find'));
  hooks.key.push((e, key, mod) => {
    if (state.large || e.target.closest('dialog')) return false;
    if (mod && !e.altKey && (key === 'f' || key === 'g')) {
      e.preventDefault();
      if (!session || key === 'f') open();
      if (key === 'g') find(e.shiftKey ? 'prev' : 'next');
      return true;
    }
    if (!session) return false;
    if (key === 'escape') {
      e.preventDefault();
      close();
      return true;
    }
    if (e.target === replacement && key === 'enter' && !e.shiftKey) {
      e.preventDefault();
      replace(false);
      return true;
    }
    if ((e.target === query || e.target === replacement) && key === 'enter') {
      e.preventDefault();
      find(e.shiftKey ? 'prev' : hit ? 'next' : 'find');
      return true;
    }
    return false;
  });
  hooks.status.push(() => {
    trigger.hidden = state.large;
    edits.hidden = state.readOnly;
    trigger.title = state.readOnly ? '查找（只读）' : '查找与替换 (⌘F / Ctrl+F)';
    if (session && (!state.raw || state.large)) detach();
    else if (session) clear();
  });
  resetHooks.push(() => { detach(); query.value = replacement.value = ''; });
});
