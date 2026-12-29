import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const lead='桃花带露浓，明月伴清风，取 ',tex=String.raw`\(g=10\,\mathrm{m/s^2}\)`,tail='后面的字。';
  const open=async(text,pos=null,end=pos)=>p.evaluate(async({text,pos,end})=>{
    loadFile({name:'句读.md',text});if(pos!=null)draw(pos,end,{direction:'backward'});
    await document.fonts.ready;
  },{text,pos,end});
  const check=async(left,right)=>{
    // No expectation about the font's width. Sweep the entire range of
    // possible line breaks and compare actual glyphs to the MathML box.
    const bad=await p.evaluate(({left,right})=>{
      const eq=paper.querySelector('math'),root=eq?.closest('p,.inline-sheet,li,h3');
      if(!root)return 'no formula';
      const it=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
      const all=[];let t,joined='';
      while(t=it.nextNode()){
        if(t.parentElement.closest('math')){
          if(!joined.endsWith('#'))joined+='#';
          continue;
        }
        all.push({t,at:joined.length});joined+=t.data;
      }
      const index=joined.indexOf('#');
      if(!joined.includes(left+'#'+right))return joined;
      const ranges=[];
      for(let j=index-left.length;j<=index+right.length;j++){
        if(j===index)continue;
        const {t,at}=all.find(e=>j>=e.at&&j<e.at+e.t.length),r=document.createRange();
        r.setStart(t,j-at);r.setEnd(t,j-at+1);ranges.push(r);
      }
      let wraps=0,flat=0;
      for(let width=247;width<=618;width+=7){
        paper.style.width=width+'px';
        const b=eq.getBoundingClientRect();
        if(b.top-root.getBoundingClientRect().top>18)wraps++;else flat++;
        for(const range of ranges){
          const r=range.getBoundingClientRect();
          if(r.top>b.bottom-4||r.bottom<b.top+4)return {width,y:b.top,glyphY:r.top,text:range.toString()};
        }
        if(paper.scrollWidth>paper.clientWidth+1)return {overflow:width};
      }
      return wraps&&flat?null:{flat,wraps};
    },{left,right});
    assert.equal(bad,null,JSON.stringify(bad));
  };
  for(const [prefix,l,r] of [['','','。'],['','（','）。'],['### ','「','」'],['> ','（','），'],['- [ ] ','《','》']]){
    const text=prefix+lead+l+tex+r+tail,at=text.indexOf(tex);
    for(const [a,b] of [[null,null],[prefix.length+1],[at],[at+tex.length],[text.length],[at,at+tex.length+r.length+1]]){
      await open(text,a,b);
      await check(l,r);
      assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
    }
  }
  const text=lead+'（'+tex+'）。'+tail;
  for(const active of [false,true]){
    for(const glyph of ['（','）','。','后']){
      await open(text,active?1:null);
      const i=glyph==='。'?text.indexOf('。'):text.indexOf(glyph);
      const xy=await p.evaluate(({glyph,i})=>{
        paper.style.width='320px';
        const root=paper.querySelector('.inline-sheet,p'),it=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
        let t;while(t=it.nextNode()){
          if(!t.data.includes(glyph)||t.parentElement.closest('math'))continue;
          const at=t.data.indexOf(glyph),r=document.createRange();
          r.setStart(t,at);r.setEnd(t,at+1);
          const b=r.getBoundingClientRect();return [b.left+2,b.top+b.height*.55];
        }
      },{glyph,i});
      await p.mouse.click(...xy);
      await k.insertText('新');
      assert.equal(await p.evaluate(()=>serialized()),text.slice(0,i)+'新'+text.slice(i));
      await k.press('Meta+z');
      assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
    }
  }
  await open(text);
  await q('#paper math').click();await k.press('ArrowRight');
  assert.equal(await f.evaluate(el=>el.selectionStart),text.indexOf('\\)'));
  await k.insertText('+3');
  assert.equal(await p.evaluate(()=>serialized()),text.replace('\\)','+3\\)'));
  await k.press('Meta+z');await k.press('Meta+/');
  assert.equal(await f.inputValue(),text);
  assert.equal(await q('.mac-math-phrase').count(),0);
},{width:715,height:500});
console.log('Mac CJK brackets and punctuation travel with inline math across line wraps, select, click, edit and undo');
