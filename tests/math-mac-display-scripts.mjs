import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// 10pt amsmath article. Width, height, depth, rise and optional drop in
// pt. Subtract the scriptstyle glyph height/depth from the display box.
const rows=[
  ["x^2",10.2014,8.64003,0,4.12892],
  ["b^2",8.77779,8.64003,0,4.12892],
  ["i^n",8.88846,7.1428,0,4.12891],
  ["T^n",12.67598,7.1428,0,4.12891],
  ["f^2",10.45839,8.64003,1.94444,4.12892],
  ["x^{n+1}",21.28365,8.64003,0,4.12892],
  ["G^{N+1}",25.57227,8.91226,0,4.12892],
  ["Q^{mn}",20.44499,7.1428,1.94444,4.12891],
  ["x^{\\pm}",12.46529,8.46227,0,4.12893],
  ["a^+",11.9248,8.46227,0,4.12893],
  ["A^\\ast",12.09724,7.38586,0,4.12892],
  ["A^\\dagger",11.66669,8.99002,0,4.12892],
  ["A^\\top",14.25003,8.99002,0,4.12892],
  ["x^{\\circ}",10.3125,7.38586,0,4.12892],
  ["F^\\times",14.56947,8.46227,0,4.12893],
  ["x_i^2",10.2014,8.64003,2.47217,4.12892,2.47217],
  ["x_j^2",10.2014,8.64003,3.83327,4.12892,2.47217],
  ["f_i^2",10.45839,8.64003,2.47217,4.12892,2.47217],
  ["x_1^2",10.2014,8.64003,2.47217,4.12892,2.47217],
  ["T_j^j",11.44621,9.43745,4.14851,4.80552,2.78741],
  ["x_i^{n+1}",21.28365,8.78888,2.78741,4.27777,2.78741],
  ["x_{i+1}^2",19.1696,8.64003,3.30551,4.12892,2.47217],
  ["a_{ij}^k",12.32874,8.99002,3.83327,4.12892,2.47217],
  ["x_{\\pm}^2",12.46529,8.64003,3.30551,4.12892,2.47217],
  ["x_\\pm^\\mp",12.46529,8.61111,3.32217,4.27777,2.48883],
  ["J_{\\pm}^\\dagger",12.29515,9.66663,3.32217,4.80553,2.48883],
  ["x_\\parallel^\\perp",12.46529,8.99002,4.471,4.12892,2.721],
  ["a_n^{2n-1}",24.95149,8.64003,2.47217,4.12892,2.47217]
];
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const text=rows.map(([tex])=>'$$\n'+tex+'\n$$').join('\n\n');
  const terms=q('#paper math[display=block]');
  const peak=[0,0,0,0,0];
  for(const tags of ['none','all']){
    await p.evaluate(async({text,tags})=>{
      equationTags=tags;loadFile({name:'Symbols.md',text});await document.fonts.ready;
    },{text,tags});
    const values=await terms.evaluateAll(async terms=>{
      const rect=e=>e.getBoundingClientRect();
      const mark=e=>e.appendChild(document.createElementNS(e.namespaceURI,'mspace'));
      const sizes=[];
      for(const px of [16,24,32,48]){
        for(const t of terms)t.style.fontSize=px+'px';
        rect(terms[0]);await document.fonts.ready;
        sizes.push(terms.map(t=>{
          const box=t.querySelector('.rm-display-power,.rm-display-pair');
          if(!box)return t.outerHTML.slice(0,180);
          const script=box.firstElementChild,base=script.firstElementChild;
          const a=mark(base),b=mark(script.lastElementChild);
          const c=script.children.length===3?mark(script.children[1]):null;
          const bounds=rect(box),y=rect(a).top;
          const row=[bounds.width,y-bounds.top,bounds.bottom-y,y-rect(b).top];
          if(c)row.push(rect(c).top-y);
          a.remove();b.remove();c?.remove();
          return row.map(v=>v*10/px);
        }));
      }
      for(const t of terms)t.style.removeProperty('font-size');
      return sizes;
    });
    for(const batch of values){
      assert.equal(batch.length,rows.length);
      for(const [i,got] of batch.entries()){
        const [tex,...expected]=rows[i];
        const why=JSON.stringify({tags,tex,expected,got});
        assert.equal(got.length,expected.length,why);
        for(const [j,value] of got.entries()){
          const delta=Math.abs(value-expected[j]);
          peak[j]=Math.max(peak[j],delta);
          assert.ok(delta<.055,why);
        }
      }
    }
    assert.equal(await terms.locator('.rm-display-body').count(),tags==='none'?0:rows.length);
  }
  const term=terms.nth(23);
  // The caret, TeX preview and automatic number must describe this one
  // expression, even when identical letters occur in other equations.
  await term.locator('mi').first().click();
  assert.equal(await f.inputValue(),'$$\nx_{\\pm}^2\n$$');
  assert.equal(await q('.equation-preview .rm-display-pair').count(),1);
  await f.evaluate(el=>el.setSelectionRange(el.value.indexOf('pm'),el.value.indexOf('pm')+2));
  await k.insertText('mp');
  assert.equal(await q('.equation-preview .rm-display-pair mo').textContent(),'∓');
  await k.press('Meta+z');await k.press('Escape');
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  if(process.env.RILLMARK_MATH_METRICS)console.log('Display script errors in pt',peak);
});
console.log('Display powers and pairs match TeX widths, heights and both baselines with and without Mac equation numbers');
