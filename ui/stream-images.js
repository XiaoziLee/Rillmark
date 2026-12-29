// Keep the original Markdown offsets, so editing adjacent paragraphs never
// puts a large base64 payload in a wrapped textarea or in the typing delta.
function foldStreamImages(groups, text) {
  if (groups.length < 2 || !/data:image\//i.test(text)) return groups;
  const markers = /(?:\]\(|\bsrc[ \t]*=[ \t]*["'])data:image\/(?:png|jpeg|gif|webp);base64,/gi;
  const payload = /[a-z0-9+/]+={0,2}/iy;
  const result = [];
  let next = 0, cursor = 0;
  function copy(until) {
    while (cursor < until) {
      const group = groups[next];
      const stop = Math.min(group.end,until);
      if (cursor === group.start && stop === group.end) result.push(group);
      else {
        const source = text.slice(cursor,stop);
        const lines = (source.match(/\n/g)?.length || 0) + Number(!source.endsWith('\n'));
        result.push({...group,start:cursor,end:stop,lines});
      }
      cursor = stop;
      if (stop === group.end) next++;
    }
  }
  let candidate = 0, block = -1, tick = -1;
  for (const marker of text.matchAll(markers)) {
    const html = marker[0][0] !== ']';
    const base = Math.max(cursor,marker.index-4096);
    const label = text.slice(base,marker.index).lastIndexOf(html ? '<' : '![');
    if (label < 0) continue;
    const start = base+label;
    if (text[start-1] === '\\') continue;
    if (html) {
      if (!/^<img[ \t][^<>\n\r]*$/i.test(text.slice(start,marker.index))) continue;
    } else {
      const alt = text.slice(start+2,marker.index);
      if (/[\r\n]/.test(alt) || /[\[\]]/.test(alt.replace(/\\./g,''))) continue;
    }
    const data = marker.index+marker[0].length;
    payload.lastIndex = data;
    if (!payload.test(text)) continue;
    const size = payload.lastIndex-data;
    let end = payload.lastIndex+1;
    if (html) {
      if (!["'",'"'].includes(text[end-1])) continue;
      const close = text.slice(end,end+4096).match(/^[^<>\r\n]*>/);
      if (!close) continue;
      end += close[0].length;
    } else if (text[end-1] !== ')') continue;
    while (candidate < groups.length && groups[candidate].end <= start) candidate++;
    const first = groups[candidate];
    if (!first || first.end >= end) continue;
    if (first.kind === 'html' && html) {
      // Never promote a tag nested in a larger, untrusted HTML block.
      if (text.slice(first.blockStart,start).trim() || text.slice(end,first.blockEnd).trim()) continue;
    } else if (first.kind !== 'paragraph') continue;
    let last = candidate;
    while (last < groups.length && groups[last].end < end) last++;
    if (!groups[last] || groups[last].blockStart !== first.blockStart) continue;
    // Do not reinterpret quoted examples, inline code or escaped syntax.
    if (first.blockStart !== block) {
      block = first.blockStart;
      tick = text.slice(block,first.blockEnd).indexOf('\x60');
    }
    if (tick >= 0 && tick < start-block) continue;
    copy(start);
    cursor = end + Number(text[end] === '\n' && end < groups[last].end);
    result.push({start,end:cursor,kind:'markdown',partial:false,lines:1,blocks:1,imageUnits:size});
    next = last + Number(cursor === groups[last].end);
  }
  if (!result.length) return groups;
  copy(text.length);
  return result;
}

// Probe only the final unfinished Markdown reference. Do not follow other
// schemes, line breaks or malformed data. Return 0 for "needs another page",
// -1 for invalid syntax, or the exclusive end of a complete reference.
const streamImageTypes = ['png','jpeg','gif','webp'].map(t=>'data:image/'+t+';base64,');
const streamImageLimit = Math.ceil(1024*1024/3)*4;
function streamImageEnd(ref) {
  if (ref[0] === '<') {
    const attr = /\bsrc[ \t]*=[ \t]*(["'])/i.exec(ref.slice(0,4096));
    if (!attr) return ref.length < 4096 && !ref.includes('>') ? 0 : -1;
    const end = streamImageDataEnd(ref,attr.index+attr[0].length,attr[1]);
    if (end <= 0) return end;
    const close = ref.indexOf('>',end);
    if (close < 0) return ref.length-end < 4096 ? 0 : -1;
    return close-end < 4096 ? close+1 : -1;
  }
  let i = 2;
  while (i < ref.length && i <= 4096 && ref[i] !== ']') {
    if (ref[i] === '[') return -1;
    if (ref[i] === '\\') i++;
    if (ref[i] === '\r' || ref[i] === '\n') return -1;
    i++;
  }
  if (i > 4096) return -1;
  if (i+1 >= ref.length) return 0;
  if (ref[i+1] !== '(') return -1;
  return streamImageDataEnd(ref,i+2,')');
}
function streamImageDataEnd(ref,i,quote) {
  const prefix = ref.slice(i,i+32).toLowerCase();
  const scheme = streamImageTypes.find(t=>prefix.startsWith(t));
  if (!scheme) return streamImageTypes.some(t=>t.startsWith(prefix)) ? 0 : -1;
  i += scheme.length;
  const end = ref.indexOf(quote,i);
  const size = (end<0 ? ref.length : end)-i;
  if (size > streamImageLimit || !/^[a-z0-9+/]*={0,2}$/i.test(ref.slice(i,i+size))) return -1;
  if (end < 0) return 0;
  return size ? end+1 : -1;
}

function pendingStreamImage(text) {
  const tag = text.lastIndexOf('<');
  const start = Math.max(text.lastIndexOf('!['),tag >= 0 && /^<img(?:[ \t]|$)/i.test(text.slice(tag)) ? tag : -1);
  if (start < 0 || text[start-1] === '\\' || text.length-start > streamImageLimit+4160) return '';
  if (text.lastIndexOf('\n') > start || text.lastIndexOf('\r') > start) return '';
  const ref = text.slice(start);
  return streamImageEnd(ref) === 0 ? ref : '';
}
function needStreamImages(text) {
  return !!pendingStreamImage(text);
}

// Reading a complete image can span more than the normal three-page window.
// Limit both the encoded length and the number of requests, even when many
// pages have been edited down to empty strings. Keep the immutable records
// for store.bind(), consulting the edit map only to recognize the reference.
async function extendStreamImages(store, records, edits=pageEdits) {
  if (!records.length || records.at(-1).page+1 >= store.total) return records;
  const raw = entry => edits.get(entry.page)?.text ?? entry.text;
  const parts = records.map(raw);
  if (!parts.some(text=>text.includes('![') || text.endsWith('!') || text.includes('<'))) return records;
  let ref = pendingStreamImage(parts.join(''));
  if (!ref) return records;
  const expanded = records.slice();
  let first = records.at(-1).page+1;
  const limit = Math.min(first+24,store.total);
  let batch = 1, keep = records.length;
  while (first < limit) {
    const pages = await store.fetch(first,Math.min(batch,limit-first));
    if (!pages.length) break;
    for (const entry of pages) {
      expanded.push(entry);
      // A nearly empty tail cannot anchor a scroll to the next window.
      // In that case retain one adjacent page of normal prose.
      if (!ref) {
        keep = expanded.length;
        ref = pendingStreamImage(raw(entry));
        if (!ref) return expanded;
        continue;
      }
      ref += raw(entry);
      const end = streamImageEnd(ref);
      if (end < 0) return keep === records.length ? records : expanded.slice(0,keep);
      if (end === 0) continue;
      keep = expanded.length;
      const tail = ref.slice(end);
      ref = pendingStreamImage(tail);
      if (!ref && tail.length >= 4096) return expanded;
    }
    first += pages.length;
    batch = Math.min(4,batch*2);
  }
  return keep === records.length ? records : expanded.slice(0,keep);
}
