// A 100 MiB or 1 GiB temporary manuscript with an editable 512 KiB opening.
// Reconstruct edits from original byte ranges independently of Rust saves.
import assert from 'node:assert/strict';

export function manuscript(first,last='尾页\r保留🌙\r\n',mib=100){
  assert.ok(mib===100||mib===1024);
  const page=65536,size=mib*2**20,region=8*page;
  const pad=(text,len)=>text+'x'.repeat(len-Buffer.byteLength(text)-4)+'\r\n\r\n';
  const parts=[pad(first,region),pad('Middle 🟢\n\n',page),pad(last,page)];
  const gaps=[(size-region-2*page)/2,(size-region-2*page)/2];
  let comparisons=0;
  return {
    get comparisons(){return comparisons},
    init:{op:'initBands',parts,gaps},
    async disk(send,body){
      const expected={length:size+Buffer.byteLength(body)-region,firstDifference:null};
      const result=await send({op:'checkBands',parts:[body,...parts.slice(1)],gaps});
      assert.deepEqual(result,expected);comparisons++;
    },
    check(base,expected,{dirty,patches}){
      assert.equal(dirty,base!==expected);
      const bytes=Buffer.from(base),chunks=[];
      let end=0;
      for(const patch of patches){
        assert.ok(end<=patch.offset&&patch.offset<=patch.next&&patch.next<=bytes.length);
        assert.ok(bytes.subarray(patch.offset,patch.next).equals(Buffer.from(patch.original)));
        chunks.push(bytes.subarray(end,patch.offset),Buffer.from(patch.text));
        end=patch.next;
      }
      chunks.push(bytes.subarray(end));
      assert.ok(Buffer.concat(chunks).equals(Buffer.from(expected)),'wrong first-band bytes');
    },
  };
}
