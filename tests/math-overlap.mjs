import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const names=['mathclap','mathllap','mathrlap'];
const limit='1\\le i \\le n';
const text=names.map(name=>'$$X\\'+name+'{abcd}Y$$').concat(
  '$$\\sum x_i$$','$$\\sum_{'+limit+'} x_i$$','$$\\sum_{\\mathclap{'+limit+'}}x_i$$'
).join('\n\n');

await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'零宽公式.md',text}),text);
  await p.evaluate(async()=>{
    await document.fonts.ready;
    // WebKit updates the transform reference box on the next paint.
    await Promise.all(document.getAnimations().filter(a=>a.animationName==='rm-overlap-bounds').map(a=>a.finished));
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  });
  const blocks=q('#paper math[display=block]');
  assert.equal(await blocks.count(),6);
  const metrics=await blocks.evaluateAll(nodes=>{
    const box=e=>e.getBoundingClientRect();
    const measure=e=>{
      const padded=e.querySelector('mpadded[width="0"]'),frame=box(padded),body=box(padded.firstElementChild);
      return {width:frame.width,h:frame.height,ink:body.width,rise:body.height,
        anchor:(frame.left-body.left)/body.width,gap:box(e.lastElementChild).left-box(e.firstElementChild).right};
    };
    const sum=nodes.slice(3).map(node=>{
      const sigma=box(node.querySelector('mo'));
      const x=box(node.querySelector('msub'));
      const lower=node.querySelector('mpadded[width="0"]>mrow');
      const center=r=>r.left+r.width/2;
      return {advance:x.left-sigma.left,offset:lower?(center(box(lower))-center(sigma))/sigma.width:0};
    });
    return {directions:nodes.slice(0,3).map(measure),sum};
  });
  const msg=JSON.stringify(metrics);
  if(process.env.RILLMARK_MATH_METRICS==='1')console.log('overlap',msg);
  for(const [i,m] of metrics.directions.entries()){
    assert.ok(m.width<.1&&Math.abs(m.gap)<.1&&m.ink>20&&m.rise>10&&Math.abs(m.h-m.rise)<.1,msg);
    assert.ok(Math.abs(m.anchor-[.5,1,0][i])*m.ink<.6,msg);
  }
  const [bare,wide,clap]=metrics.sum;
  assert.ok(wide.advance>bare.advance+2&&Math.abs(bare.advance-clap.advance)<.5,msg);
  assert.ok(Math.abs(clap.offset)<.1,msg);
  await blocks.last().locator('mo').first().click();
  assert.equal(await f.inputValue(),text.split('\n\n').at(-1));
  await f.fill('$$\\sum_{\\mathclap{\\wrong}}x_i$$');
  await q('.tex-issue').click();
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'\\wrong');
  await k.insertText(limit);await k.press('Escape');
  assert.equal(await p.evaluate(()=>serialized()),text);
  for(const format of ['plain','html']){
    const dl=p.waitForEvent('download');
    await q('#export').click();await q('#export-'+format).click();
    const html=await readFile(await (await dl).path(),'utf8');
    for(const name of names)assert.ok(html.includes('class="rm-'+name+'"'));
    for(const offset of ['-0.5width','-1width'])assert.ok(html.includes('lspace="'+offset+'"'));
    if(format==='plain')assert.doesNotMatch(html,/<style\b| style="/);
    else for(const shift of ['-50%','-100%'])assert.ok(html.includes('translateX('+shift+')'));
    assert.ok(!html.includes('0.000034em'));
  }
});
console.log('Math overlap direction, centred sum limits, source diagnostics and zero-width HTML survive export');
