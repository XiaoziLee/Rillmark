import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// LaTeX 10pt article + amsmath, amssymb, \displaystyle. Output of
// \the\wd0, \the\ht0 and \the\dp0 for the same hboxes as math-reference.
const samples=[
  ["\\begin{matrix}1&2\\\\3&4\\end{matrix}",20.00003,14.5,9.5],
  ["\\begin{matrix}1&2&3\\\\4&5&6\\\\7&8&9\\end{matrix}",35.00005,20.5,15.5],
  ["\\begin{matrix}1\\end{matrix}",5.00002,8.5,3.5],
  ["\\begin{matrix}a&b&c\\end{matrix}",33.9051,8.5,3.5],
  ["\\begin{matrix}a\\\\b\\\\c\\\\d\\end{matrix}",5.28589,26.5,21.5],
  ["\\sqrt{\\begin{matrix}1&2\\\\3&4\\end{matrix}}",30.00005,18.8383,11.56197],
  ["\\sqrt{\\begin{matrix}1&2&3\\\\4&5&6\\\\7&8&9\\end{matrix}}",45.55563,24.83836,17.56203],
  ["\\sqrt[3]{\\begin{matrix}1&2\\\\3&4\\end{matrix}}",30.62517,18.8383,11.56197],
  ["\\sqrt[3]{\\begin{matrix}1&2&3\\\\4&5&6\\\\7&8&9\\end{matrix}}",46.18076,24.83836,17.56203],
  ["\\sqrt[n]{\\begin{matrix}1&2\\\\3&4\\end{matrix}}",31.62633,18.8383,11.56197],
  ["\\sqrt[n]{\\begin{matrix}1&2&3\\\\4&5&6\\\\7&8&9\\end{matrix}}",47.18192,24.83836,17.56203],
];
const source=samples.map(([expr])=>'$$\n'+expr+'\n$$').join('\n\n');
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'matrix.md',text}),source);
  const measure=async scope=>{
    for(const size of [16,24,36]){
      const data=await scope.locator('math').evaluateAll(async(ms,px)=>{
        const markers=ms.map(m=>{
          m.style.cssText='display:inline;display:inline math;font-size:'+px+'px;padding:0;overflow:visible';
          const mark=document.createElementNS(m.namespaceURI,'mspace');
          m.append(mark);
          return mark;
        });
        ms[0].getBoundingClientRect();await document.fonts.ready;
        return ms.map((m,i)=>{
          const rect=e=>e.getBoundingClientRect();
          const {top,bottom,width}=rect(m),baseline=rect(markers[i]).top;
          const table=m.querySelector('mtable'),first=table.querySelector('mtd');
          const pitch=rect(table).height/table.children.length;
          const gap=first.nextElementSibling
            ? rect(first.nextElementSibling.firstElementChild).left-rect(first.firstElementChild).right
            : null;
          const index=m.querySelector('.rm-degree');
          const start=index?rect(index).left-rect(m).left:null;
          markers[i].remove();
          return [width,baseline-top,bottom-baseline,pitch,gap,start].map(v=>v===null?null:v/px*10);
        });
      },size);
      assert.equal(data.length,samples.length);
      samples.forEach(([expr,w,h,d],i)=>{
        const [width,height,depth,pitch,gap,start]=data[i];
        const msg=JSON.stringify({expr,size,w,h,d,measure:data[i]});
        assert.ok(Math.abs(width-w)<.06,msg);
        assert.ok(Math.abs(height-h)<.08&&Math.abs(depth-d)<.08,msg);
        assert.ok(Math.abs(pitch-12)<.02,msg);
        if(gap!==null)assert.ok(Math.abs(gap-10)<.02,msg);
        if(start!==null)assert.ok(Math.abs(start-50/18)<.025,msg);
      });
    }
  };
  await measure(q('#paper'));
  const save=p.waitForEvent('download');await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await save).path(),'utf8');
  const copy=await p.context().browser().newPage();
  try{await copy.setContent(html);await measure(copy)}finally{await copy.close()}
  assert.equal(await p.evaluate(()=>state.text),source);
});
