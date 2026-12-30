// A fragment's Markdown remains exactly source.slice(start,end). Language
// hints and repeated table headers are presentation only, never editable text.
function streamContext(source, range, meta, last=true) {
  if (!range.partial) return null;
  const {start,end,kind,carried,blockStart,blockEnd} = range;
  const chunk = source.slice(start,end);
  const whole = !carried && start === blockStart && end === blockEnd;

  // Don't let the virtual wrap turn '#', a list marker or a fence in the
  // middle of a physical line into a new block. Keep real inline formatting.
  if(kind==='paragraph'&&(carried||start>blockStart&&source[start-1]!=='\n')&&
     /^(?:[^\p{L}\p{N}]|\d{1,9}[.)])/u.test(chunk)){
    const lead='\u2060';
    const items=call({op:'render',text:lead+chunk,inline:state.inline,
      syntax:{...syntaxFeatures,fragment:true}});
    if(items.length===1&&items[0].kind==='paragraph'&&items[0].html.startsWith('<p>'+lead)){
      return {kind,html:items[0].html.replace(lead,'')};
    }
    const p=document.createElement('p');
    p.textContent=chunk;
    return {kind,html:p.outerHTML};
  }

  function literal(value, language) {
    const pre = document.createElement('pre');
    const code = document.createElement('code');
    if (/^[a-z0-9._+#-]{1,32}$/i.test(language || '')) code.className = 'language-' + language;
    code.textContent = value;
    pre.append(code);
    return pre.outerHTML;
  }

  if (kind === 'math') {
    // A partial TeX expression may be missing braces, macros or parent nodes.
    // Only pass complete equations to the normal MathML renderer.
    const value = chunk.trim();
    if (whole && value.length > 4 && (
      (value.startsWith('$$') && value.endsWith('$$')) ||
      (value.startsWith('\\[') && value.endsWith('\\]')) ||
      /^(~{3,}|\x60{3,})\s*math[^\n]*\n[\s\S]*\n\1$/.test(value)
    )) return null;
    return {kind:'math',literal:{prefix:'',suffix:''},html:literal(chunk,'tex')};
  }

  if (kind === 'code') {
    // Rust already proved the continued first line opens this block. Read
    // the missing part of the language tag for display only. It must never
    // enter the editable fragment or imply a verified whole-block origin.
    const split=carried&&!meta?.fence&&meta?.continued&&meta.fencePrefix;
    const line = (split||'')+source.slice(blockStart,Math.min(blockEnd,blockStart+256)).split('\n',1)[0];
    const opener = carried&&!split ? null : /^ {0,3}(\x60{3,}|~{3,})[ \t]*([^\s]*)/.exec(line);
    const marker = carried&&!split?meta?.fence:opener?.[1];
    const language = carried&&!split?meta?.language:opener?.[2];
    const width = carried&&!split?meta?.fenceLength||marker?.length:marker?.length;
    let body = chunk, prefix = '';
    if (opener && start === blockStart && body.includes('\n')) {
      prefix = body.slice(0,body.indexOf('\n')+1);
      body = body.slice(prefix.length);
    }
    if (marker && end === blockEnd && (last||end<source.length||chunk.endsWith('\n'))) {
      const lineEnd = body.endsWith('\n') ? body.length-1 : body.length;
      const at = body.lastIndexOf('\n',lineEnd-1)+1;
      const closing = /^ {0,3}(\x60+|~+)[ \t\r]*$/.exec(body.slice(at,lineEnd));
      const complete = at > 0 || body.length < chunk.length ||
        (start > 0 ? source[start-1] === '\n' : !meta?.continued);
      if (complete && closing && closing[1][0] === marker[0] && closing[1].length >= width) {
        body = body.slice(0,at);
      }
    }
    // Inside a larger fence, a complete-looking inner example must not
    // acquire diagram or language controls capable of editing the fragment.
    const suffix=chunk.slice(prefix.length+body.length);
    const continued=!prefix&&(start>0?source[start-1]!=='\n':!!meta?.continued);
    const indent=opener?line.indexOf(opener[1]):0;
    return {kind:completeFence(chunk)?'code-fragment':kind, html:literal(body,language),
      literal:{prefix,suffix,continued,indent,
        codeOrigin:marker&&!split?{blockStart,carried,marker:marker[0],width,
          blockLine:carried?meta?.blockLine:undefined}:null,
        language:/^[a-z0-9._+#-]{1,32}$/i.test(language||'')?language:''}};
  }

  if (kind !== 'table') return null;
  // A fragment must not activate a whole-table grid editor. Its synthetic
  // header may be outside the editable range or even on a different page.
  const result = html => ({kind:'table-fragment', html});
  const raw = () => ({...result(literal(chunk)),literal:{prefix:'',suffix:''}});
  const origin = carried ? meta?.tableHead : source.slice(blockStart,Math.min(blockEnd,blockStart+4096));
  if (!origin) return raw();
  const lines = origin.split('\n',3);
  if (lines.length < 2 || (carried && lines.length !== 2)) return raw();
  const header = lines[0] + '\n' + lines[1];
  if (!carried && (blockEnd - blockStart > origin.length && lines.length < 3 ||
      start !== blockStart && start < blockStart + header.length)) return raw();
  let body = chunk, head = '', tail = '', offset = 0;
  // If a physical row itself crosses a window or chunk boundary, retain
  // the exact half-row as text. Never invent missing cells or drop bytes.
  if (start === blockStart ? carried && meta?.continued : source[start-1] !== '\n') {
    const stop = body.indexOf('\n')+1;
    if (!stop) return raw();
    head = literal(body.slice(0,stop));
    offset = stop;
    body = body.slice(stop);
  }
  if ((end < blockEnd || !last && end === source.length) && !body.endsWith('\n')) {
    const cut = body.lastIndexOf('\n')+1;
    tail = literal(body.slice(cut));
    body = body.slice(0,cut);
  }
  if (!body) return raw();
  const repeated=carried||start!==blockStart;
  const text = repeated ? header + '\n' + body : body;
  // A short group of ragged rows can still generate thousands of empty
  // cells when prefixed by a wide header. Keep that source literal.
  const count = (text.match(/\n/g)?.length??0)+Number(!text.endsWith('\n'));
  if (!streamTableFits(text,count,true)) return raw();
  const rendered = call({op:'render',text,inline:state.inline});
  if (rendered.length !== 1 || rendered[0].kind !== 'table') return raw();
  return {...result(head + '<div class="table">' + rendered[0].html + '</div>' + tail),
    gridPart:{header,repeated,blockStart,blockPage:carried?meta?.blockPage:null,
      rowsAt:offset+(repeated?0:Math.min(body.length,header.length+1)),rowsEnd:offset+body.length}};
}
