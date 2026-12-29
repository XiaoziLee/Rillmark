import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// A display matrix may sit inside an extra row for its two signs.
// Measure the real MathML table and its individual baselines. In Gecko
// the surrounding inline math box can instead have the height of prose.
export async function measuredGrid(page,q,samples){
  const source=samples.map(([tex])=>'$$\n'+tex+'\n$$').join('\n\n');
  await page.evaluate(text=>loadFile({name:'矩阵.md',text}),source);
  const peak=[0,0,0,0];
  async function measure(target){
    const results=await target.locator('math').evaluateAll(async terms=>{
      const mark=t=>t.appendChild(document.createElementNS(t.namespaceURI,'mspace'));
      const rect=t=>t.getBoundingClientRect();
      const sizes=[];
      for(const size of [16,24,36,48]){
        for(const m of terms){
          m.parentElement.style.whiteSpace='nowrap';
          m.style.cssText='display:inline;display:inline math;font-size:'+size+'px;padding:0;overflow:visible';
        }
        rect(terms[0]);await document.fonts.ready;
        sizes.push(terms.map(m=>{
          const grid=m.querySelector('.rm-cell-grid');
          if(!grid)return {error:m.outerHTML.slice(0,250)};
          const pt=v=>v*10/size;
          const width=pt(rect(m).width),box=rect(grid);
          const sign=grid.parentElement.localName==='mrow';
          const frame=sign?rect(grid.parentElement):box;
          const l=pt(box.left-frame.left),r=pt(frame.right-box.right);
          const axis=mark(m);
          const above=pt(rect(axis).top-box.top),below=pt(box.bottom-rect(axis).top);
          axis.remove();
          const rows=[...grid.children].map(row=>{
            const b=rect(row);
            return [...row.children].map(cell=>{
              const marker=mark(cell.firstElementChild);
              const baseline=rect(marker).top;
              marker.remove();
              return [pt(baseline-b.top),pt(b.bottom-baseline)];
            });
          });
          return {size,width,above,below,rows,sign,l,r};
        }));
      }
      return sizes;
    });
    for(const observations of results){
      assert.equal(observations.length,samples.length);
      for(const [i,m] of observations.entries()){
        const [tex,w,h,d,rows]=samples[i],why=JSON.stringify({tex,w,h,d,rows,m});
        assert.ok(!m.error,why);
        assert.equal(m.rows.length,rows.length,why);
        peak[0]=Math.max(peak[0],Math.abs(m.width-w));
        peak[1]=Math.max(peak[1],Math.abs(m.above+m.below-h-d));
        peak[2]=Math.max(peak[2],Math.abs(m.above-h),Math.abs(m.below-d));
        assert.ok(peak[0]<.12&&peak[1]<.12&&peak[2]<.12,why);
        if(m.sign)assert.ok(m.l>5&&Math.abs(m.l-m.r)<.05,why);
        for(const [j,cells] of m.rows.entries()){
          for(const [up,down] of cells){
            peak[3]=Math.max(peak[3],Math.abs(up-rows[j][0]),Math.abs(down-rows[j][1]));
            assert.ok(peak[3]<.08,why);
          }
        }
      }
    }
  }
  await measure(q('#paper'));
  const download=page.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await(await download).path(),'utf8');
  const copy=await page.context().browser().newPage();
  try{await copy.setContent(html);await measure(copy)}finally{await copy.close()}
  assert.deepEqual(await page.evaluate(()=>[state.text,dirty]),[source,false]);
  if(process.env.RILLMARK_MATH_METRICS)console.log('Matrix errors in pt, width / height / axis / row',peak);
}
