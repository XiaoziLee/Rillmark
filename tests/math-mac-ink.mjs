import {test,browserType} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  await p.emulateMedia({colorScheme:'light'});
  const open=text=>p.evaluate(text=>{loadFile({name:'源稿.md',text});draw(4)},text);
  const ink=q('.mac-tex-ink');
  const raw='$$\nE=\\frac{1}{2}mv^2\n  +U(x) % <b>示例</b>\n$$';
  const keys=()=>p.evaluate(()=>Array.from(CSS.highlights.keys()).filter(k=>k.startsWith('tex-')));
  await open(raw);
  if(!await p.evaluate(()=>typeof Highlight==='function'&&CSS?.highlights&&CSS.supports('selector(::highlight(tex-command))'))){
    assert.equal(await ink.count(),0);assert.equal(await f.inputValue(),raw);return;
  }
  assert.equal(await ink.textContent(),raw);
  assert.equal(await ink.getAttribute('aria-hidden'),'true');
  assert.equal(await ink.locator('*').count(),0);
  assert.deepEqual(await p.evaluate(()=>Array.from(CSS.highlights.get('tex-command'),r=>r.toString())),['\\frac']);
  assert.ok(await f.evaluate(el=>{const r=el.getBoundingClientRect();return document.elementFromPoint(r.left+22,r.top+45)===el}));
  await f.evaluate(el=>el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true})));
  assert.equal(await ink.count(),0);assert.deepEqual(await keys(),[]);
  await f.evaluate(el=>el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true})));
  assert.equal(await ink.textContent(),raw);
  await k.press('Meta+a');await k.insertText('a^2');
  assert.equal(await ink.textContent(),'$$\na^2\n$$');assert.ok(!(await keys()).includes('tex-command'));
  await k.press('Meta+z');assert.equal(await ink.textContent(),raw);
  await k.press('Escape');assert.deepEqual(await keys(),[]);
  await open(raw);await k.press('Meta+/');assert.equal(await ink.count(),0);assert.deepEqual(await keys(),[]);
  await k.press('Meta+/');assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[raw,false]);
  await open('$$\n\\text{שלום}\n$$');assert.equal(await ink.count(),0);
  await open('$$\n'+'x'.repeat(16400)+'\n$$');assert.equal(await ink.count(),0);
  if(browserType.name()!=='webkit')return;
  // Comparing the two drawings catches wrapped rows shifting by one glyph.
  // The long CJK/emoji row used to wrap differently with inline spans.
  await p.addStyleTag({content:'#paper textarea{caret-color:transparent!important}'});
  const png=async()=> (await f.screenshot({animations:'disabled'})).toString('base64');
  for(const [width,text,scale=1] of [[860,raw],[340,raw],[680,raw,1.4],[540,raw,.85],[415,'$$\n\\text{中文🌙}'+('f(x)+x+y+').repeat(12)+'X\n$$'],[475,'$$\\frac{a}{b}$$']]){
    await p.evaluate(scale=>paper.style.setProperty('--document-scale',scale),scale);
    await p.setViewportSize({width,height:750});await open(text);
    assert.equal(parseFloat(await ink.evaluate(el=>getComputedStyle(el).fontSize)),15*scale);
    assert.equal(await ink.evaluate(el=>getComputedStyle(el).fontSize),await f.evaluate(el=>getComputedStyle(el).fontSize));
    assert.equal(await ink.textContent(),text);
    const colored=await png();
    await p.evaluate(()=>{for(const key of Array.from(CSS.highlights.keys()))if(key.startsWith('tex-'))CSS.highlights.delete(key)});
    const mono=await png();
    await ink.evaluate(el=>el.remove());
    const native=await png();
    const [delta,tint]=await p.evaluate(async images=>{
      const pixels=async data=>{
        const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();
        const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;
        const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
        return ctx.getImageData(0,0,img.width,img.height).data;
      };
      const [color,a,b]=await Promise.all(images.map(pixels));
      let delta=0,tint=0;
      for(let i=0;i<a.length;i+=4){
        if(Math.abs(a[i]-b[i])>5)delta++;
        if(color[i+1]>color[i]+20||color[i+2]>color[i]+30)tint++;
      }
      return [delta,tint];
    },[colored,mono,native]);
    assert.ok(delta<8,JSON.stringify({width,delta}));
    assert.ok(tint>5,JSON.stringify({width,tint}));
  }
});
console.log('Mac TeX ink matches native wraps and click targets with real colors, IME handoff and no stale ranges');
