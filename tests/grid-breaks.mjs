import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async p=>{
  for(const [text,expected] of [
    ['a<Br />甲🌙<br/>e\u0301<br>尾',['<Br />','<br/>','<br>']],
    ['<br />',['<br />']],
    ['<br><br />连续<br/>',['<br>','<br />','<br/>']],
    ['**头<br>尾** 以及 `<br />`',['<br>']],
    ['甲 &lt;br&gt; <br title="行"> \\<br> 乙',[]],
    ['链接 [A<br>B](./test.md) 与 $x^2$',['<br>']],
  ]){
    const result=await p.evaluate(text=>{
      const parts=call({op:'gridBreaks',text,inline:true});
      const table='| One | Two |\n| --- | --- |\n| 1 | '+text+' |';
      const node=document.createElement('template');
      node.innerHTML=call({op:'render',text:table,inline:true})[0].html;
      return [parts.map(([a,b])=>text.slice(a,b)),node.content.querySelectorAll('td br').length];
    },text);
    assert.deepEqual(result,[expected,expected.length],text);
  }
});
console.log('Rust exposes the same table breaks as the Markdown reader at exact UTF-16 boundaries');
