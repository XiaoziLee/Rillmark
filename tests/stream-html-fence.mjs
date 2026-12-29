import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

await test(async(p,k,f,q)=>{
  const checks=await p.evaluate(async()=>{
    async function render(chunks){
      let out='',rest='',result;
      const session=streamExportFence(chunks[0],(value,first,end,language)=>{
        out+=(first?'['+language+']':'')+value+(end?'!':'');
      });
      for(let i=0;i<chunks.length;i++){
        rest+=chunks[i];
        result=await session(rest,i===chunks.length-1);
        rest=rest.slice(result.consumed);
      }
      return [out,rest,result.done];
    }
    const ticks='\x60'.repeat(3);
    const giant='🌏'.repeat(32768);
    const [plain,tail]=await render(['~~~text\n'+giant,'~~~\n~~','~\n## End']);
    return [
      await render(['  ~~~~rust\n  let x=42;\n  ~~~\n ~','~~~','~ \t\n# 标题']),
      await render([ticks+'js\n\tfoo\n','  '+ticks]),
      await render(['  ~~~bad"onclick\n\ttext\nnonclosed']),
      plain==='[text]'+giant+'~~~\n!',tail,
      !!streamExportFence('    code\n'),!!streamExportFence('~~~'+'x'.repeat(4096)+'\n')
    ];
  });
  assert.deepEqual(checks,[['[rust]let x=42;\n~~~\n!','# 标题',true],
    ['[js]\tfoo\n!','',true],['[]  text\nnonclosed!','',true],true,'## End',false,false]);
  const body='~~~~\n# 不是真标题\n</code></pre><script>1</script>\n'+
    ('  甲 & 🌔\n'.repeat(175000))+'~~~~~~ x\n';
  const md='# 开头\n\n~~~~~Rust\n'+body+'  ~~~~~~~\n# 末尾';
  const pick=p.waitForEvent('filechooser');
  await q('#open').click();
  await (await pick).setFiles({name:'超长代码.md',mimeType:'text/markdown',buffer:Buffer.from(md)});
  await q('#paper.continuous').waitFor();
  await q('#export').click();await q('#export-stream-outline').click();
  const pending=p.waitForEvent('download',{timeout:30000});
  await q('#stream-outline-settings button[type=submit]').click();
  const html=await readFile(await (await pending).path(),'utf8');
  assert.ok(!html.includes('<script>'));
  const result=await p.evaluate(html=>{
    const dom=new DOMParser().parseFromString(html,'text/html');
    return [dom.querySelector('pre.stream-code code.language-Rust')?.textContent,
      ...Array.from(dom.querySelectorAll('#rm-outline a'),a=>a.textContent)];
  },html);
  assert.ok(result[0]===body,'All code preserved with no fence markers added');
  assert.deepEqual(result.slice(1),['开头','末尾']);
});
console.log('Oversize code HTML preserves indentation, long lines, quoted syntax and outline boundaries');
