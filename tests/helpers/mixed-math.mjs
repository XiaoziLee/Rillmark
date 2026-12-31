import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// The outer span marks a real line of English and Chinese prose. An empty
// MathML space independently locates the formula's baseline in that line.
// Scale the paragraph, not only the formula: the font ratio and line height
// must be the ones in the reader's active theme and standalone HTML export.
export async function mixedMath(page,q,rows,verify,boxSelector){
  const source=rows.map(([tex])=>'前行 gy 行  \n正文 W $'+tex+'$ 中  \n后行 Qp 段').join('\n\n');
  await page.evaluate(text=>{state.inline=true;loadFile({name:'混排.md',text})},source);
  async function measure(target){
    const groups=await target.locator('p > math:not([display=block])').evaluateAll(async(ms,boxSelector)=>{
      const rect=e=>e.getBoundingClientRect();
      const marker=()=>{
        const span=document.createElement('span');
        span.style.cssText='display:inline-block;overflow:hidden;width:0;height:0;vertical-align:baseline';
        return span;
      };
      const cases=ms.map(m=>{
        const para=m.closest('p'),first=marker(),middle=marker(),last=marker();
        const baseline=document.createElementNS(m.namespaceURI,'mspace');
        const style=para.getAttribute('style');
        para.prepend(first);m.before(middle);para.append(last);
        return {para,m,first,middle,last,baseline,style};
      });
      const result=[];
      for(const size of [16,18,24,32]){
        for(const {para} of cases)para.style.fontSize=size+'px';
        rect(ms[0]);await document.fonts.ready;
        // Gecko inserts a thin space between an mfrac and an empty
        // mspace. Read the untouched formula before probing its baseline.
        const values=cases.map(({para,m,first,middle,last})=>{
          // Gecko gives inline math the surrounding prose's line box.
          // A standalone fraction can instead supply its own bounds.
          const b=rect(typeof boxSelector==='string'?m.querySelector(boxSelector):m);
          const y=rect(middle).top,unit=parseFloat(getComputedStyle(m).fontSize)/10;
          const top=boxSelector?.top?rect(m.querySelector(boxSelector.top)).top:b.top;
          const bottom=boxSelector?.bottom?rect(m.querySelector(boxSelector.bottom)).bottom:b.bottom;
          return {size,unit,width:b.width/unit,above:(y-top)/unit,below:(bottom-y)/unit,
            line:parseFloat(getComputedStyle(para).lineHeight),
            before:y-rect(first).top,after:rect(last).top-y};
        });
        for(const {m,baseline} of cases)m.append(baseline);
        cases.forEach(({middle,baseline},i)=>values[i].baseline=rect(baseline).top-rect(middle).top);
        for(const {baseline} of cases)baseline.remove();
        result.push(values);
      }
      for(const {para,first,middle,last,style} of cases){
        first.remove();middle.remove();last.remove();
        if(style==null)para.removeAttribute('style');else para.setAttribute('style',style);
      }
      return result;
    },boxSelector);
    assert.equal(groups.length,4);
    for(const measurements of groups){
      assert.equal(measurements.length,rows.length);
      for(const [i,actual] of measurements.entries()){
        const [tex,width,above,below]=rows[i];
        const expected={tex,width,above,below};
        const reason=JSON.stringify({expected,actual});
        assert.ok(Math.abs(actual.baseline)<.1,reason);
        assert.ok(Math.abs(actual.unit*10/actual.size-1.06)<.01,reason);
        verify(actual,expected,reason);
      }
    }
  }
  await measure(q('#paper'));
  const saved=page.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await saved).path(),'utf8');
  const copy=await page.context().browser().newPage();
  try{await copy.setContent(html);await measure(copy)}finally{await copy.close()}
  assert.deepEqual(await page.evaluate(()=>[state.text,dirty]),[source,false]);
}
