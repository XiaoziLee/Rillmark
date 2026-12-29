// Exercise the repository's actual Markdown and artwork in the editor.
import {test} from '../browser.mjs';
import {readFileSync,readdirSync} from 'node:fs';
import assert from 'node:assert/strict';

const chinese=process.argv.includes('--zh');
const file=chinese?'README.zh-CN.md':'README.md';
const text=readFileSync(file,'utf8');
const prefix=chinese?'echo-':'echo-en-';
assert.ok(text.includes(chinese?'docs/山谷里的回声.md':'docs/Echo.md'));
const assets={};
for(const name of readdirSync('docs/images')){
  if(!/^(?:echo|rillmark)-.*\.(png|webp)$/.test(name))continue;
  const path='docs/images/'+name;
  if(name.startsWith('echo-')&&name.startsWith('echo-en-')===chinese)continue;
  assets[path]='data:image/'+name.split('.').pop()+';base64,'+readFileSync(path).toString('base64');
}
await test(async(p,k,f,q)=>{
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
  assert.equal(await img.count(),2);
  assert.equal(await q('#paper .static-html a[data-document]').count(),3);
  assert.equal(await q('#paper .static-html').count(),4);
  for(const width of [920,430])for(const dark of [false,true])for(const reduce of [false,true]){
    const theme=dark?'dark':'light';
    await p.setViewportSize({width,height:880});
    await p.emulateMedia({reducedMotion:reduce?'reduce':'no-preference'});
    await p.evaluate(dark=>macSurface.run(dark?'mac-ink':'mac-white'),dark);
    const names=['rillmark-'+theme+'.png',prefix+theme+(width<560?'-narrow':'')+(reduce?'-still':'')+'.webp'];
    for(const [i,name] of names.entries()){
      await p.waitForFunction(({i,url})=>{
        const image=document.querySelectorAll('#paper .static-html img')[i];
        return image.src===url&&image.complete&&image.naturalWidth>0;
      },{i,url:assets['docs/images/'+name]});
    }
    assert.equal(await img.first().evaluate(el=>el.width),248);
    assert.ok(await img.last().evaluate(el=>el.width<=el.closest('.block').clientWidth+1));
    assert.equal(await p.evaluate(()=>serialized()),text);
    if(!reduce)await p.screenshot({path:'test-results/mac-'+file.replace('.md','-')+theme+'-'+width+'.png'});
  }
  assert.deepEqual(requests,[]);
  console.log('README rendered with 3 local links, 2 logos and all 8 WebP variants');
});
