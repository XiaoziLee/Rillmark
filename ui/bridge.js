// One WASM instance per editor. Pointers only live for a single synchronous call.
function connect(core) {
  const enc = new TextEncoder(), dec = new TextDecoder('utf-8', {fatal:true});
  return function call(request) {
    if(request.op==='task'||request.op==='render'||request.op==='mathRuns')request={syntax:syntaxFeatures,...request};
    // The stats worker embeds connect() alone. An older WASM module or
    // unsupported batch keeps the existing JSON bridge as well.
    let ptr;
    if(request.op==='scanContext'&&typeof core.execute_scan==='function'&&typeof streamScanFrame==='function'){
      ptr=streamScanFrame(core,enc,request);
    }
    if(ptr==null){
      const data = enc.encode(JSON.stringify(request));
      const at = core.input(data.length);
      new Uint8Array(core.memory.buffer, at, data.length).set(data);
      ptr = core.execute();
    }
    const reply = JSON.parse(dec.decode(new Uint8Array(core.memory.buffer, ptr, core.length())));
    if ('error' in reply) throw new Error(reply.error);
    return reply.ok;
  };
}
