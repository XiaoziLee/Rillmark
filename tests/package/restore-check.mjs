import assert from 'node:assert/strict';

// Deliberately independent of both the WASM and Rust page implementations.
// Reassemble against the generation made durable by the previous Ctrl+S.
export function restoredBytes(base,patches){
  const input=Buffer.from(base),parts=[];
  let at=0;
  for(const {offset,next,original,text} of patches){
    assert.ok(Number.isSafeInteger(offset)&&Number.isSafeInteger(next)&&
      offset>=at&&next>=offset&&next<=input.length,'invalid or overlapping byte range');
    assert.ok(input.subarray(offset,next).equals(Buffer.from(original)),'stale page bytes');
    parts.push(input.subarray(at,offset),Buffer.from(text));
    at=next;
  }
  parts.push(input.subarray(at));
  return Buffer.concat(parts);
}
