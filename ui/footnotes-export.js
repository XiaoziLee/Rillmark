// The parser supplies numbered markers. Keep fragment URLs out of the live
// editor, and add them only to a detached export snapshot.
function projectFootnotes(article) {
  const definitions=new Map();
  const local=value=>/^[1-9]\d*$/.test(value);
  for (const note of article.querySelectorAll('aside.footnote[data-note]')) {
    const number=note.dataset.note;
    if (!local(number) || definitions.has(number)) continue;
    note.id='rm-note-'+number;
    note.setAttribute('role','doc-footnote');
    definitions.set(number,note);
  }
  const ids=new Set();
  function anchor(marker,target,label,role) {
    const link=document.createElement('a');
    link.className=marker.className;
    link.setAttribute('href','#'+target);
    link.setAttribute('role',role);
    link.setAttribute('aria-label',label);
    link.append(...marker.childNodes);
    marker.replaceWith(link);
    return link;
  }
  for (const ref of article.querySelectorAll('span.footnote-ref')) {
    const {note,ref:occurrence}=ref.dataset;
    const definition=definitions.get(note);
    const id='rm-noteref-'+note+'-'+occurrence;
    if (!definition || !local(occurrence) || ids.has(id)) continue;
    ids.add(id);
    anchor(ref,definition.id,'脚注 '+note,'doc-noteref').id=id;
  }
  for (const [number,definition] of definitions) {
    for (const back of definition.querySelectorAll(':scope > span.footnote-back')) {
      const occurrence=back.dataset.ref;
      const id='rm-noteref-'+number+'-'+occurrence;
      if (ids.has(id)) anchor(back,id,'返回脚注 '+number+' 的第 '+occurrence+' 处引用','doc-backlink');
    }
  }
}
