import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from '../browser.mjs';

// Verify the actual displayed glyphs, including long CJK lines. An SVG may
// have plausible nominal dimensions even when a label escapes its viewBox.
export async function checkChart(kind, {source,invalid,message,corrected,needle}, geometry){
  const fence=code=>'~~~mermaid\n'+code+'\n~~~';
  await test(async (p,k,f,q)=>{
    const requests=[];
    p.on('request',req=>{if(/^https?:/i.test(req.url()))requests.push(req.url())});
    await p.evaluate(text=>loadFile({name:'diagram.md',text}),fence(source));
    const chart=q('.diagram-'+kind);
    if(await q('.diagram-error').count())throw Error(await q('.diagram-error').innerText());
    assert.equal(await chart.count(),1);
    const issues=await chart.evaluate(svg=>{
      const bounds=svg.getBoundingClientRect(),errors=[];
      const labels=[...svg.querySelectorAll('text')].filter(e=>e.textContent.trim());
      for(const [i,t] of labels.entries()){
        const a=t.getBoundingClientRect();
        if(a.left<bounds.left-1||a.top<bounds.top-1||a.right>bounds.right+1||a.bottom>bounds.bottom+1)
          errors.push('outside: '+t.textContent);
        for (const other of labels.slice(i+1)){
          const b=other.getBoundingClientRect();
          if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)
            errors.push('overlap: '+t.textContent+' / '+other.textContent);
        }
      }
      return errors;
    });
    assert.deepEqual(issues,[]);
    await geometry(chart);
    if(process.env.RILLMARK_DIAGRAM_SHOTS){
      const {width,height}=await chart.boundingBox();
      await p.setViewportSize({width:Math.max(1040,Math.ceil(width)+250),height:Math.max(800,Math.ceil(height)+250)});
      await chart.screenshot({path:'test-results/'+kind+'.png'});
    }
    await p.emulateMedia({colorScheme:'dark'});
    await p.waitForFunction(()=>document.documentElement.dataset.palette==='dark');
    assert.equal(await chart.locator('text').first().evaluate(el=>getComputedStyle(el).fill),'rgb(235, 240, 241)');
    const pending=p.waitForEvent('download');
    await q('.diagram-export').selectOption('svg');
    const xml=await readFile(await (await pending).path(),'utf8');
    assert.ok(xml.includes('diagram-'+kind));
    assert.doesNotMatch(xml,/<script|<image|<foreignObject|<a\s|style=|url\(/i);
    await chart.locator('text').first().click();
    assert.equal(await f.inputValue(),fence(source));
    await f.fill(fence(invalid));
    assert.match(await q('.diagram-error').innerText(),message);
    assert.equal(await chart.count(),0);
    await f.fill(fence(corrected));
    assert.equal(await chart.count(),1);
    assert.ok((await chart.textContent()).includes(needle));
    assert.equal(await chart.locator('script,image,a,style,foreignObject').count(),0);
    await k.press('Escape');
    assert.equal(await p.evaluate(()=>serialized()),fence(corrected));
    assert.deepEqual(requests,[]);
  });
}
