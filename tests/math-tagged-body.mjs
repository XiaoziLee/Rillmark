import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const samples=[
  ['x_n+y_j','.rm-single-index'],
  ['x_{\\text{avg}}','.rm-script-low'],
  ['a>b','.rm-inequality'],
  ['\\sqrt{x^2}','.rm-short-power'],
  ['\\limsup_{n\\to\\infty}x_n','.rm-compound-limit'],
  ['\\int_0^1 x\\,dx','.rm-bounds'],
  ['\\iint_A f(x,y)','.rm-integral'],
  ['\\begin{pmatrix}a&b\\\\[3pt]c&d\\end{pmatrix}','.rm-skip-medium'],
  ['\\begin{bmatrix}a&b\\\\c&d\\end{bmatrix}','.rm-skip-small'],
  ['\\begin{matrix}1&2\\\\3&4\\end{matrix}','.rm-matrix'],
  ['\\sqrt{x}','.rm-short-root']
];
const source=samples.map(([tex])=>'$$'+tex+'$$').join('\n\n')+
  '\n\n$$\\sqrt{x^2}\\tag{补题 3b}\\label{example}$$';

await test(async(p,k,f,q)=>{
  await p.emulateMedia({colorScheme:'light'});
  await p.evaluate(text=>loadFile({name:'编号.md',text}),source);
  // WebKit reports the f's mi box without its descender in the outer
  // display, but with it in an mtd. Compare the actual text range AND
  // the painted pixels relative to the first integral in both layouts.
  const integrandInk=async()=>{
    const m=q('math[display=block]').nth(samples.findIndex(([,marker])=>marker==='.rm-integral'));
    const png=(await m.screenshot()).toString('base64');
    return m.evaluate(async(el,png)=>{
      const rect=node=>node.getBoundingClientRect();
      const r=rect(el),f=rect(el.querySelector('.rm-integrand-f')),sign=rect(el.querySelector('.rm-integral mo'));
      const img=new Image();img.src='data:image/png;base64,'+png;await img.decode();
      const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
      const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
      const pixels=ctx.getImageData(0,0,c.width,c.height).data;
      function ink(box){
        let top=c.height,bottom=-1;
        for(let x=Math.ceil(box.left-r.left);x<Math.floor(box.right-r.left);x++){
          for(let y=0;y<c.height;y++)if(pixels[(y*c.width+x)*4]<192){
            top=Math.min(top,y);bottom=Math.max(bottom,y);
          }
        }
        return [top,bottom];
      }
      const [start]=ink(sign),[a,b]=ink(f);
      return [a-start,b-start,b-a+1];
    },png);
  };
  const measure=async mode=>{
    await q('#equation-tags').selectOption(mode);
    return q('math[display=block]').evaluateAll(async(ms,markers)=>{
      ms[0].getBoundingClientRect();
      await document.fonts.ready;
      const box=e=>e.getBoundingClientRect();
      return ms.map((m,i)=>{
        const cell=m.querySelector('.rm-display-body');
        const tag=cell?.nextElementSibling.querySelector('mtext');
        const root=cell??m;
        const outer=box(m),body=box(root);
        const glyphs=Array.from(root.querySelectorAll('mi,mn,mo,mtext'));
        const first=box(glyphs[0]);
        return {
          font:getComputedStyle(m).fontSize,
          marked:!!root.querySelector(markers[i]),
          html:root.innerHTML,
          glyphs:glyphs.map(el=>{
            if(el.matches('.rm-integrand-f')){
              const text=new Range();text.selectNodeContents(el);
              const r=box(text);return [r.x-first.x,r.y-first.y,r.width,r.height];
            }
            const r=box(el);return [r.x-first.x,r.y-first.y,r.width,r.height];
          }),
          tag:tag?.textContent,
          center:(body.left+body.right-outer.left-outer.right)/2,
          right:tag&&outer.right-box(tag).right,
          gap:tag&&box(tag).left-Math.max(...glyphs.map(e=>box(e).right))
        };
      });
    },samples.map(row=>row[1]).concat('.rm-short-power'));
  };
  for(const width of [960,390]){
    await p.setViewportSize({width,height:840});
    const plain=await measure('none'),ink=await integrandInk();
    const numbered=await measure('all'),tagInk=await integrandInk();
    assert.ok(ink[2]>10&&tagInk[2]>10&&ink.every((v,i)=>Math.abs(tagInk[i]-v)<=1),
      JSON.stringify({width,ink,tagInk}));
    assert.equal(numbered.length,samples.length+1);
    for(const [i,actual] of numbered.entries()){
      const before=plain[i],name=(samples[i]?.[0]??'tag')+' at '+width;
      assert.equal(actual.font,before.font,name);
      assert.ok(before.marked&&actual.marked,name);
      assert.equal(actual.html,before.html,name);
      assert.equal(actual.tag,i===samples.length?'(补题\u00a03b)':'('+(i+1)+')',name);
      assert.ok(Math.abs(actual.center)<1&&Math.abs(actual.right)<1&&actual.gap>2,
        name+': '+JSON.stringify([actual.center,actual.right,actual.gap]));
      for(const [j,rect] of actual.glyphs.entries())for(const [axis,value] of rect.entries()){
        const previous=before.glyphs[j][axis];
        assert.ok(Math.abs(value-previous)<1.1,JSON.stringify({name,j,axis,previous,value}));
      }
    }
  }
  await q('#export').click();
  const done=p.waitForEvent('download');
  await q('#export-html').click();
  const html=await readFile(await (await done).path(),'utf8');
  assert.equal(html.match(/class="rm-display-body"/g)?.length,samples.length+1);
  assert.ok(html.includes('id="rm-eq-example"'));
  assert.deepEqual(await p.evaluate(()=>[state.text,dirty]),[source,false]);
});
console.log('Equation tags preserve display glyph geometry, matrix skips, centering and exported labels');
