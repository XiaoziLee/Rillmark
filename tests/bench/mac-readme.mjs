// Exercise the repository's actual Markdown and artwork in the editor.
import {test} from '../browser.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';

const chinese=process.argv.includes('--zh');
const file=chinese?'README.zh-CN.md':'README.md';
const text=readFileSync(file,'utf8');
const prefix=chinese?'echo-':'echo-en-';
assert.ok(text.includes(chinese?'docs/山谷里的回声.md':'docs/Echo.md'));
const assets={};
for(const [,path] of text.matchAll(/(?:src|srcset)="([^"]+)"/g)){
  assert.match(path,/^docs\/(?:images|mac-0\.33\.\d+)\/[a-z-]+\.(png|webp)$/);
  assets[path]='data:image/'+path.split('.').pop()+';base64,'+readFileSync(path).toString('base64');
}
await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(12000);
  const requests=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())});
  await p.addInitScript(assets=>{
    window.__rillMac=true;
    window.ipc={postMessage(raw){
      const {op,path}=JSON.parse(raw);
      if(op==='image')queueMicrotask(()=>receiveImage(path,assets[path]));
    }};
  },assets);
  await p.emulateMedia({colorScheme:'light',reducedMotion:'no-preference'});
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(({text,name})=>loadFile({text,name}),{text,name:file});
  const img=q('#paper .static-html img');
  await p.waitForFunction(()=>document.querySelectorAll('#paper .static-html img').length===12);
  assert.equal(await q('#paper .static-html a[data-document]').count(),1);
  assert.equal(await q('#paper .static-html a[data-heading]').count(),5);
  assert.equal(await q('#paper .static-html a[data-external]').count(),2);
  assert.equal(await q('#paper .static-html h1').textContent(),chinese?'Rillmark · 溪墨':'Rillmark');
  for(const width of [920,430])for(const dark of [false,true])for(const reduce of [false,true]){
    const theme=dark?'dark':'light';
    await p.setViewportSize({width,height:880});
    await p.emulateMedia({reducedMotion:reduce?'reduce':'no-preference'});
    await p.evaluate(dark=>macSurface.run(dark?'mac-ink':'mac-white'),dark);
    const stem=theme+(width<560?'-narrow':'');
    const names=['docs/images/stream-'+theme+'.png','docs/images/mac-preview.png',
      'docs/images/'+prefix+stem+(reduce?'-still':'')+'.webp',
      'docs/images/'+(chinese?'table-':'table-en-')+stem+'.webp',
      'docs/mac-0.33.37/night-watch-'+stem+'.png',
      'docs/mac-0.33.36/shot-log-'+stem+'.png',
      'docs/mac-0.33.34/drift-'+stem+'.png','docs/mac-0.33.35/buoy-'+stem+'.png',
      'docs/mac-0.33.33/garden-'+stem+'.png',
      'docs/mac-0.33.32/bend-'+stem+'.png',
      'docs/mac-0.33.31/river-'+stem+'.png',
      'docs/mac-0.33.28/'+(width<560?'detail':'narrow')+(dark?'-dark':'')+'.png'];
    for(const [i,name] of names.entries()){
      await p.waitForFunction(({i,url})=>{
        const image=document.querySelectorAll('#paper .static-html img')[i];
        return image.src===url&&image.complete&&image.naturalWidth>0;
      },{i,url:assets[name]});
    }
    assert.equal(await img.first().evaluate(el=>el.width),92);
    assert.ok(await img.evaluateAll(images=>images.every(el=>el.width<=el.closest('.block').clientWidth+1)));
    assert.equal(await p.evaluate(()=>serialized()),text);
    if(!reduce)await p.screenshot({path:'test-results/mac-'+file.replace('.md','-')+theme+'-'+width+'.png'});
  }
  for(const [i,label] of (chinese?['上手','动手试写','功能','性能','常见问题']:['Quick start','Writing examples','Features','Performance','FAQ']).entries()){
    const link=q('#paper .static-html a[data-heading]').nth(i);
    await link.click({modifiers:['Meta']});
    assert.equal(await p.evaluate(()=>state.caret),text.indexOf('## '+label+'\n'),label);
    await k.press('Alt+ArrowLeft');
    assert.ok(await link.evaluate(el=>el===document.activeElement));
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  }
  assert.deepEqual(requests,[]);
  console.log('README rendered both themes, 12 pictures, 5 section links and 2 downloads offline');
});
