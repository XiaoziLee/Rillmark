import assert from 'node:assert/strict';

const PAGE=65536;
const beginning='\ufeff# 前言\r\n\r\n';
const prefix=beginning+'x'.repeat(2*PAGE-Buffer.byteLength(beginning)-6)+'\r\n\r\n';
export const line='长段落'+'a'.repeat(4*PAGE)+'末端';
const tail='未选中\r\n\r\n'+'尾'.repeat(740000);
export const source=prefix+'##\t起😀点\r\n'+line+'\r\r# 末行\n'+tail;
export function formatted(n){
  const marker=n?'#'.repeat(n)+' ':'';
  return prefix+marker+'起😀点\r\n'+marker+line+'\r\r'+marker+'末行\n'+tail;
}
assert.equal(Buffer.byteLength(prefix+'##'),2*PAGE);

// Transferred to a browser page, so all input comes from its argument.
export async function selectHeading(raw){
  state.raw=raw;
  await flow.jump({page:2,offset:1});
  const records=await flow.store.fetch(2,5);
  const point=(record,word,offset)=>{
    const pos=pagePlain(record.text,record.page).indexOf(word);
    if(pos<0)throw Error('missing fixture location');
    return {page:record.page,offset:pos+offset};
  };
  const first=point(records[0],'起😀点',3),last=point(records.at(-1),'末行',1);
  streamSelection.select(raw?first:last,raw?last:first);
}
