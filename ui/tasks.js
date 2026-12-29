// Number only the actual checkboxes rendered by pulldown, within their block.
hooks.mount.push((node, b) => {
  if (!b.html.includes('checkbox') || pageBusy) return;
  node.querySelectorAll('input[type=checkbox]').forEach((box, index) => {
    box.disabled = state.readOnly;
    let label = '';
    for (let child = box.nextSibling; child; child = child.nextSibling) {
      if (child.nodeName === 'UL' || child.nodeName === 'OL') break;
      label += child.textContent;
    }
    box.setAttribute('aria-label', label.trim() || '任务 ' + (index + 1));
    function toggle(event) {
      event.stopPropagation();
      if (state.readOnly || !node.isConnected) return event.preventDefault();
      try {
        const start = b.start;
        // A task with an empty label needs its original line ending for the
        // parser to see the whitespace following the closing bracket.
        const end = b.end + (state.text[b.end] === '\n' ? 1 : 0);
        const text = state.text.slice(start, end);
        const value = call({ op: 'task', text, start: index });
        // Preserve this exact item for a subsequent paragraph-menu command,
        // even for duplicate labels or nested lists.
        let at=0;
        while(at<text.length&&text[at]===value[at])at++;
        replaceRange(start, end, value);
        state.caret=start+at;
        if(event.type==='toggle-task-and-edit')return draw(state.caret);
        draw();
        const fresh = blocks.find(block => block.start === start)?.node;
        fresh?.querySelectorAll('input[type=checkbox]')[index]?.focus({preventScroll: true});
      } catch (error) {
        event.preventDefault();
        notify(error.message);
      }
    }
    box.addEventListener('click',toggle);
    box.addEventListener('toggle-task-and-edit',toggle);
  });
});

// Control-X belongs to the task under the caret. Command-X still cuts.
hooks.key.push((event,key)=>{
  if(!desktop||window.__rillMac!==true||!event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||
      key!=='x'||event.target!==active?.field&&!event.target.matches('#paper .block input[type=checkbox]'))return false;
  event.preventDefault();
  if(!event.repeat)executeEditorCommand('toggleTasks');
  return true;
});
