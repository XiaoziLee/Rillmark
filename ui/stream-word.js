// The remote selection field is a clipboard target, not a copy of the
// document. Segment a bounded slice of the actual text on the current line.
// Skip horizontal white space towards one adjacent segment. Never guess a
// clipped word, consume a line break or split an emoji at the insertion point.
function streamWordRange(text,at,backward){
  if(!globalThis.Intl?.Segmenter)return;
  let start=at,end=at;
  while(start&&at-start<2048&&text[start-1]!=='\n')start--;
  while(end<text.length&&end-at<2048&&text[end]!=='\n')end++;
  if(backward?start===at:end===at)return;
  if(/[\udc00-\udfff]/.test(text.charAt(start)))start--;
  if(/[\udc00-\udfff]/.test(text.charAt(end)))end++;
  let edge=backward?start:end;
  try{
    const segments=new Intl.Segmenter('zh',{granularity:'word'}).segment(text.slice(start,end));
    for(const {index,segment} of segments){
      const a=start+index,b=a+segment.length;
      if(backward&&a>=at)break;
      if(!segment.trim())continue;
      if(backward)edge=a;
      else if(b>at){edge=b;break}
    }
  }catch{return}
  if(backward?edge===start&&start&&text[start-1]!=='\n':
     edge===end&&end<text.length&&text[end]!=='\n')return;
  const a=backward?edge:at,b=backward?at:edge;
  // Word breaking can vary with a platform's locale data. Rust's grapheme
  // boundaries remain authoritative for every deletion.
  if(a<b&&graphemeAt(text,a)?.[0]===a&&graphemeAt(text,b-1)?.[1]===b)return [a,b];
}
