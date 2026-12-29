import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(15000);
  const head=[
    '📝 开头',
    '$$\\newcommand{\\sq}[1]{#1^2}$$',
    '$$\\sqrt[3]{8}=2$$',
    '~~~js\nconst first = array[0];\n~~~',
    '<!-- [example][inert] -->',
    '行内 $\\sqrt[5]{32}$ 与 `a[3]`',
    '结束'
  ].join('\n\n')+'\n\n';
  async function open(more){
    return p.evaluate(async({head,more})=>{
      const file=new File([head,more,'test paragraph\n\n'.repeat(152000),'[real]: #尾声\n\n# 尾声'],'下标.md');
      const slice=file.slice.bind(file);
      window.requests=[];
      file.slice=(a,b,...rest)=>{requests.push([a,b]);return slice(a,b,...rest)};
      state.inline=true;equationTags='all';
      await webPage(file,0,true);
    },{head,more});
  }
  await open('');
  await q('#paper mroot').first().waitFor();
  await q('#paper pre code').first().waitFor();
  // Wait well beyond the 90 ms timer that looks up absent references.
  await p.evaluate(()=>new Promise(resolve=>setTimeout(resolve,450)));
  const info=await p.evaluate(()=>({requests,large:state.large,dirty}));
  assert.deepEqual(info,{requests:[[0,65537]],large:true,dirty:false});
  await open('内联 `x[0]` 旁边真正的 [链接][real]\n\n');
  await q('#paper a[data-heading="尾声"]').first().waitFor({timeout:30000});
  assert.ok(await p.evaluate(()=>requests.length>1&&!dirty));
});
console.log('Literal square brackets in inline and display TeX, code and comments avoid full-document link scans');
