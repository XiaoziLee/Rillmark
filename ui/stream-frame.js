// Associate the original disk bytes with just this scan. The symbol key
// is skipped entirely when a request falls back to JSON.
const streamFrameData=Symbol('decoded page bodies');
// A context scan handles large strings but returns a tiny checkpoint.
// Keep the metadata as JSON. Send each body as a length-prefixed UTF-8
// field, without quoting, escaping or joining it into a larger JS string.
function streamScanFrame(core,encoder,request){
  const {pages,cursor}=request;
  if(!Array.isArray(pages)||!pages.length||pages.length>4||
     Object.keys(request).some(key=>!['op','pages','cursor'].includes(key)))return;
  let units=0;
  const bodies=[];
  for(const row of pages){
    if(typeof row?.text!=='string'||(units+=row.text.length)>4*(65536+3))return;
    const disk=request[streamFrameData]?.get(row.page);
    if(disk?.text===row.text){
      bodies.push(disk.body);
      continue;
    }
    // TextEncoder silently replaces lone surrogates, whereas the original
    // JSON protocol rejects them. Delegate invalid input to that path.
    if(!row.text.isWellFormed?.())return;
    bodies.push(encoder.encode(row.text));
  }
  const header=encoder.encode(JSON.stringify({cursor,pages:pages.map(({page,offset,next})=>({page,offset,next}))}));
  if(header.length>32768)return;
  const fields=[header,...bodies];
  const length=fields.reduce((n,data)=>n+4+data.length,0);
  const at=core.input(length);
  const bytes=new Uint8Array(core.memory.buffer,at,length),view=new DataView(bytes.buffer,at,length);
  let pos=0;
  for(const data of fields){
    view.setUint32(pos,data.length,true);
    bytes.set(data,pos+4);
    pos+=4+data.length;
  }
  return core.execute_scan();
}
