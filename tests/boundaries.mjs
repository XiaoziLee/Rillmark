import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p)=>{
  const checks=await p.evaluate(async()=>{
    const result=[];
    for(const token of ['\r\n','💡','汉','é']){
      const n=new TextEncoder().encode(token).length;
      for(let i=1;i<n;i++){
        const text='a'.repeat(PAGE-i)+token+'中'.repeat(30000);
        const file=new File([text],'页间.md');
        const b=await readWebPage(file,1),a=await readWebPage(file,0),c=await readWebPage(file,2);
        result.push(a.next===b.offset&&b.text.startsWith(token)&&b.next===c.offset&&a.text+b.text+c.text===text);
      }
    }
    return result;
  });
  assert.deepEqual(checks,Array(7).fill(true));
});
console.log('UTF-8 and CRLF anchors are identical when paging backwards');
