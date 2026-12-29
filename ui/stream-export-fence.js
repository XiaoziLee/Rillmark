// Render a top-level code fence one bounded chunk at a time. The Rust
// block classifier decides whether this is code. Never interpret code as
// markup, a diagram, or an outline entry on either pass.
function streamExportFence(buffer,emit){
  const start=buffer.indexOf('\n');
  if(start<0||start>4096)return;
  const head=/^( {0,3})(\x60{3,}|~{3,})[ \t]*([^ \t]*)/.exec(buffer.slice(0,start));
  if(!head)return;
  const [,padding,marker,language]=head;
  const safe=/^[a-z0-9._+#-]{1,32}$/i.test(language)?language:'';
  let started=false,continued=false;
  return async (source,last)=>{
    const first=!started;
    let cursor=first?start+1:0,done=false;
    const body=[];
    while(cursor<source.length){
      const newline=source.indexOf('\n',cursor);
      // Keep a possible delimiter or leading indentation in the caller's
      // buffer until its physical line ends. A very long body line streams.
      if(newline<0&&!last&&!continued&&source.length-cursor<=4096)break;
      const end=newline<0?source.length:newline+1;
      let line=source.slice(cursor,end);
      cursor=end;
      if(!continued){
        const close=/^ {0,3}(\x60{3,}|~{3,})[ \t]*\n?$/.exec(line);
        if(close&&close[1][0]===marker[0]&&close[1].length>=marker.length){
          done=true;break;
        }
        if(padding){
          const n=Math.min(padding.length,/^ */.exec(line)[0].length);
          line=n<padding.length&&line[n]==='\t'?
            ' '.repeat(4-padding.length)+line.slice(n+1):line.slice(n);
        }
      }
      continued=newline<0;
      if(emit)body.push(line);
    }
    done||=last&&cursor===source.length;
    if(emit)await emit(body.join(''),first,done,safe);
    started=true;
    return {consumed:cursor,done};
  };
}
