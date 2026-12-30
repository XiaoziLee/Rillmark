import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const samples=[
    '正文 ![图](./a.png) 文后 ',
    '正文![图](./a.png)，文后。',
    '先看 ![潮水🌙](<./图 a.png> "星图") 后续。',
    'Before ![sea](./a.png) after ',
    '个图 <img src="./tide.png" width="40" alt="潮水"> 段落。',
    '清晨 **河流** ![船](./boat.png) $x^2$ 还有山。',
    '测量。![a](./a.png)然后 $x^2$。',
    '晨光 <IMG alt=\'🌙 &amp; 月\' src=\'a.jpg\' style=\'zoom:50%;\' /> 继续。',
    '首段 ![日出](dawn.png) **清晨** \\(\\frac{1}{2}\\) 米。 ',
    '首段 <img src="dawn.png" alt="日出" width="24"> **清晨** \\(\\frac{1}{2}\\) 米。 ',
  ];
  const results=await p.evaluate(samples=>samples.map((atom,i)=>{
    const text=atom.repeat(880),plan={op:'streamRanges',text,action:'viewport',inline:true,limit:4096,first:true,last:true};
    const runs=call(plan).ranges;
    if(i>=8){
      const first=text.slice(0,runs[0].end);
      const normal=call({...plan,inline:false}).ranges[0];
      if(first.length>=900||normal.end<3800||!first.includes('dawn.png'))
        throw Error('expected short interactive runs only when equations are enabled');
    }
    let images=0,math=0,bold=0,at=0;
    for(const r of runs){
      if(r.start!==at||r.end<=at||r.end-at>4096)throw Error('invalid source boundary');
      const body=text.slice(at,r.end);
      const row=streamContext(text,r,null,true);
      const html=row?.html??call({op:'render',text:body,inline:true,syntax:{...syntaxFeatures,fragment:true}}).map(b=>b.html).join('');
      images+=(html.match(/<img /g)??[]).length;
      math+=(html.match(/<math[ >]/g)??[]).length;
      bold+=(html.match(/<strong>/g)??[]).length;
      at=r.end;
    }
    return {images,bold,math,complete:at===text.length};
  }),samples);
  for(const [i,r] of results.entries()){
    assert.deepEqual(r,{images:880,bold:[5,8,9].includes(i)?880:0,math:[5,6,8,9].includes(i)?880:0,complete:true},samples[i]);
  }
});
console.log('Mac long paragraphs retain 8,800 inline pictures including explicitly sized and zoomed HTML alongside formulas');
