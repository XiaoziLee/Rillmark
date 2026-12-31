// Keep Markdown offsets in the original document. The gap between two
// sections still belongs to the quote, even though neither field edits it.
const macQuotes=(()=>{
  const head='<blockquote>\n<p>',tail='</p>\n</blockquote>\n';
  const hard='</p>\n<p>',soft='<br />\n';
  // A render run may own the separator on either side of the split.
  // Inspect just the two complete adjacent rows inside this same quote.
  function edge(run,cut){
    const text=state.text;
    if(cut<=run.blockStart||cut>=run.blockEnd||text[cut-1]!=='\n')return;
    const before=/\n> ?\n$/.exec(text.slice(Math.max(0,cut-4),cut));
    const after=/^> ?\n/.exec(text.slice(cut,cut+3));
    const left=cut-(before?.[0].length??1),right=cut+(after?.[0].length??0);
    const from=text.lastIndexOf('\n',left-1)+1,stop=text.indexOf('\n',right);
    if(from<run.blockStart||left<=from||right>=run.blockEnd||
       (stop<0?text.length:stop)>run.blockEnd)return;
    const plain=/^> (?![>\s]|\[!|#{1,6}\s|(?:[-*+]|\d{1,9}[.)])\s|~~~|\x60\x60\x60)./;
    if(!plain.test(text.slice(from,Math.min(left,from+18)))||
       !plain.test(text.slice(right,Math.min(run.blockEnd,right+18))))return;
    return {left,right,gap:right-left>1};
  }
  function sections(block,run){
    const partial=run?.partial&&run.kind==='quote';
    if(!partial&&block.end-block.start<256)return [block];
    const source=state.text.slice(block.start,block.end);
    if(!partial&&source.length<=8192&&source.split('\n',129).length<=128)return [block];
    const {html}=block;
    if(!html.startsWith(head)||!html.endsWith(tail))return [block];
    const body=html.slice(head.length,-tail.length);
    if(/<\/?(?:blockquote|[uo]l|pre|table|h[1-6]|hr)\b/.test(body))return [block];
    // A break inside emphasis, a link, etc. cannot be cut in half. Check
    // the renderer's markup in an inert template, never the raw Markdown.
    if(body.includes(soft)){
      const template=document.createElement('template');
      template.innerHTML=html;
      if(template.content.querySelector('br:not(blockquote > p > br)'))return [block];
    }
    const lines=source.split('\n'),rows=[];
    let at=0;
    for(const [index,line] of lines.entries()){
      if(line!=='>'&&line!=='> '){
        if(!line.startsWith('> ')||line.startsWith('> > '))return [block];
        rows.push({index,start:at,end:at+line.length});
      }
      at+=line.length+1;
    }
    // Require a one-to-one match, including the kind of break. Retain the
    // original inline HTML, resolved references and typeset math.
    let i=0;
    for(const paragraph of body.split(hard)){
      let first=true;
      for(const inline of paragraph.split(soft)){
        const row=rows[i];
        if(!row||!inline||i&&first!==(row.index>rows[i-1].index+1))return [block];
        row.hard=first;row.inline=inline;
        first=false;i++;
      }
    }
    if(!i||i!==rows.length)return [block];
    const prev=partial&&edge(run,run.start),next=partial&&edge(run,run.end);
    const linked=prev?.right===block.start+rows[0].start;
    const more=next?.left===block.start+rows.at(-1).end;
    const result=[];
    for(let a=0;a<rows.length;){
      const start=a||linked?rows[a].start:0;
      let b=a+1,content=rows[a].inline;
      while(b<rows.length&&rows[b].index-rows[a].index<48&&rows[b].end-start<=4096){
        content+=(rows[b].hard?hard:soft)+rows[b].inline;
        b++;
      }
      const after=b<rows.length||more,end=after?rows[b-1].end:source.length;
      const plan=macBlocks.describe(source.slice(start,end),block);
      if(plan?.tag!=='blockquote'||plan.alert||plan.rows.some(r=>r.list||r.heading||r.depth!==1))return [block];
      result.push({...block,start:block.start+start,end:block.start+end,html:head+content+tail,
        quotePart:{before:a>0||linked,after,gap:b<rows.length?rows[b].hard:more&&next.gap}});
      a=b;
    }
    return result;
  }
  function decorate(node,block){
    node.classList.toggle('mac-quote-more',block.quotePart.after);
    node.classList.toggle('mac-quote-separated',block.quotePart.gap);
  }
  // The first paragraph can span many display sections. Stop at a
  // marker-only line, a real block boundary or the known end of file.
  // Include the next marker so Rust can distinguish a paragraph gap
  // from a trailing literal angle bracket.
  function firstEnd(block){
    const {start,end,quotePart}=block;
    if(quotePart?.before)return;
    if(!quotePart?.after)return end;
    const text=state.text.slice(start,start+65536);
    const edge=/\n(?:> ?\n> |(?=\n))/.exec(text);
    if(edge)return start+edge.index+(edge[0].length===1?0:edge[0].length);
    if(start+text.length!==state.text.length||
       state.large&&flow.store.pieces.at(-1).page+1!==flow.store.total)return;
    return state.text.endsWith('\n')?state.text.length-1:state.text.length;
  }
  function unquote(event){
    const {start,block,field}=active;
    if(!block.quotePart?.after||block.quotePart.before)return false;
    event.preventDefault();
    const end=firstEnd(block);
    if(end==null||field.value!==state.text.slice(start,active.end))return true;
    const plain=call({op:'macQuoteTakeFirst',text:state.text.slice(start,end)});
    if(plain==null)return true;
    editCommands.record([start+2,start+2,'none'],[start,start,'none'],()=>replaceRange(start,end,plain));
    draw(start);
    return true;
  }
  // A fresh Return can put the caret inside a separator that the reader
  // deliberately omitted. Bind the new blank row to its left paragraph
  // until the next render, without inserting or normalizing any markers.
  function openGap(items,pos){
    if(pos==null||state.text[pos]!=='\n'||state.text.slice(pos-2,pos)!=='> ')return;
    const left=items.find(b=>b.quotePart?.after&&b.end<pos&&pos-b.end<=6);
    if(!left||!/^\n(?:> ?\n)?> $/.test(state.text.slice(left.end,pos)))return;
    left.end=pos;
    left.quotePart.gap=/^\n> ?\n/.test(state.text.slice(pos,pos+4));
  }
  // A visual cut is never the beginning of a new quote. Ask the same
  // Rust join command about the two complete lines touching this cut.
  function join(event,backwards){
    const {block,start,end,field}=active,part=block.quotePart;
    if(!(backwards?part?.before:part?.after)||field.value!==state.text.slice(start,end))return false;
    const text=state.text;
    const gap=backwards?/\n(?:> ?\n)?$/.exec(text.slice(Math.max(0,start-4),start)):
      /^\n(?:> ?\n)?/.exec(text.slice(end,end+4));
    if(!gap)return false;
    const left=backwards?start-gap[0].length:end,right=left+gap[0].length+2;
    if(left<1||!text.startsWith('> ',right-2))return false;
    const from=text.lastIndexOf('\n',left-1)+1,stop=text.indexOf('\n',right);
    const to=stop<0?text.length:stop;
    if(to-from>16384)return false;
    const edit=call({op:'macQuoteBackspace',text:text.slice(from,to),start:right-from});
    if(!edit||edit.start!==left-from)return false;
    event.preventDefault();
    const pos=backwards?right:left;
    editCommands.record([pos,pos,'none'],[left,left,'none'],()=>replaceRange(from,to,edit.text));
    draw(left);
    return true;
  }
  // Delete from the last visible line of a quote into the next block.
  // A split inside this quote is handled by join() instead.
  function append(left,right,title){
    const {field}=active,at=left.end;
    if(active.end!==at||sourceFragment(right)||
       field.value!==state.text.slice(left.start,at)||
       !/^\n(?:[ \t]*\n)?$/.test(state.text.slice(at,right.start)))return;
    const plan=macBlocks.describe(field.value,left);
    const row=plan?.rows.at(-1);
    if(plan?.tag!=='blockquote'||plan.alert||row.depth!==1||row.list||row.heading||
       row.body>=row.end||row.end!==field.value.length)return;
    const prose=right.kind==='paragraph';
    let end=prose&&(state.dense||state.large)?flow.paragraphEnd(right):right.end;
    if(end==null||end-right.start>(prose?65536:8192))return;
    const text=state.text.slice(right.start,end);
    let value;
    if(prose){
      if(projectContents.isMarker(state.text,right)||/\n[ \t]*\n/.test(text))return;
      value=text.replaceAll('\n','\n> ');
    }else if(title){
      // Use the same UTF-16 body as heading selection. An underline or a
      // closing hash run belongs to the heading, never to the quote.
      value=text.slice(title.body,title.end);
    }else if(right.kind==='list'&&!right.listPart?.previous){
      const list=macBlocks.describe(text,right);
      if(!list||!['ol','ul'].includes(list.tag)||list.rows[0].level||
         list.rows.length===1&&right.listPart?.after)return;
      value=call({op:'macListIntoQuote',text});
      end=right.start+list.rows[0].end;
    }
    if(value==null)return;
    const caret=[at,at,'none'];
    editCommands.record(caret,caret,()=>lineEndings.join(()=>replaceRange(at,end,value)));
    draw(at);
  }
  // A selection starting at the exact end of one section owns its last
  // line as well. Otherwise the generic text-range fallback starts with
  // a bare newline and shows all the hidden markers as source.
  function combine(items,start,end){
    const a=items.findIndex(b=>b.quotePart?.after&&b.start<=start&&b.end>=start);
    if(a<0||end<=items[a].end)return;
    let b=a;
    while(items[b].end<end){
      const next=items[b+1];
      if(!items[b].quotePart?.after||!next?.quotePart?.before||
         !/^\n(?:> ?\n)?$/.test(state.text.slice(items[b].end,next.start)))return;
      b++;
    }
    if(end<items[b].start||items[b].end-items[a].start>8192)return;
    const block={...items[a],end:items[b].end,html:'',
      quotePart:{...items[b].quotePart,before:items[a].quotePart.before}};
    if(!macBlocks.describe(state.text.slice(block.start,block.end),block))return;
    items.splice(a,b-a+1,block);
  }
  return {sections,decorate,join,openGap,combine,firstEnd,unquote,append};
})();
