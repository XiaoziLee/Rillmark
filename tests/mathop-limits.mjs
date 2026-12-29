import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// 10pt article with amsmath, TeX Live 2026. The limits form of f_0^1
// is 5.97226 x 23.57775 pt, the side-script form 10.45839 x 11.45552 pt.
const samples=[
  ['$','','f','',false],['$','','f','\\limits',true],['$','','f','\\nolimits',false],
  ['$$','','f','',true],['$$','','f','\\limits',true],['$$','','f','\\nolimits',false],
  ['$','\\displaystyle','f','\\displaylimits',true],['$$','\\textstyle','f','\\displaylimits',false],
  ['$$','','\\mathrm{arg\\,max}','\\limits',true],['$','','\\mathrm{arg\\,max}','\\limits',true],
  ['$$','','\\frac{a}{b}','\\limits',true],['$$','','=','\\limits',true],
  ['$$','','f','\\limits\\nolimits',false],['$','','f','\\nolimits\\limits',true]
].map(([edge,style,body,policy,stacked])=>({source:edge+style+'\\mathop{'+body+'}'+policy+'_0^1'+edge,stacked}));
const md=samples.map(x=>x.source).join('\n\n');
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>{state.inline=true;loadFile({name:'算子.md',text})},md);
  async function verify(target){
    const rows=await target.locator('math').evaluateAll(async maths=>{
      const b=el=>el.getBoundingClientRect(),cx=el=>b(el).left+b(el).width/2,cy=el=>b(el).top+b(el).height/2;
      for(const m of maths)m.style.cssText='font-size:28px;overflow:visible';
      b(maths[0]);await document.fonts.ready;
      return maths.map(m=>{
        const wrapper=m.querySelector('msubsup,munderover');
        if(!wrapper)return null;
        const [base,low,high]=wrapper.children;
        return {tag:wrapper.localName,width:b(wrapper).width,height:b(wrapper).height,
          gap:Math.max(Math.abs(cx(base)-cx(low)),Math.abs(cx(base)-cx(high))),
          leftmost:Math.min(cx(low),cx(high))-cx(base),
          above:cy(high)<b(base).top,below:cy(low)>b(base).bottom};
      });
    });
    assert.equal(rows.length,samples.length);
    for(const [i,r] of rows.entries()){
      const {source,stacked}=samples[i],why=JSON.stringify([source,r]);
      assert.equal(r?.tag,stacked?'munderover':'msubsup',why);
      if(stacked)assert.ok(r.above&&r.below&&r.gap<1,why);
      else assert.ok(r.leftmost>4,why);
    }
    for(const [stack,side] of [[1,0],[3,5],[4,5]]){
      assert.ok(rows[stack].width<rows[side].width&&rows[stack].height>rows[side].height);
    }
  }
  await verify(q('#paper'));
  const save=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const reader=await p.context().browser().newPage();
  try{
    await reader.setContent(await readFile(await (await save).path(),'utf8'));
    await verify(reader.locator('article'));
  }finally{await reader.close()}
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[md,false]);
  await p.evaluate(()=>{loadFile({name:'算子.md',text:'$$\n\n$$'});draw(3)});
  await k.type('\\mathop');
  assert.ok((await q('.math-completions [aria-selected=true]').textContent()).startsWith('\\mathop'));
  await k.press('Tab');
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'f');
  await k.press('Tab');
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'x');
  assert.equal(await q('.equation-preview munder').count(),1);
  await k.press('Control+z');assert.equal(await f.inputValue(),'$$\n\\mathop\n$$');
});
console.log('Custom TeX operators keep local style, vertical and side-script placement, entry and export');
