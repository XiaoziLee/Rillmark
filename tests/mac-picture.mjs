import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  const network=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())});
  await p.addInitScript(()=>{
    window.__rillMac=true;window.requests=[];
    window.ipc={postMessage(raw){
      const {op,path}=JSON.parse(raw);
      if(op==='image')requests.push(path);
    }};
  });
  await p.emulateMedia({colorScheme:'light',reducedMotion:'no-preference'});
  await p.reload();await q('body[data-ready]').waitFor();
  const source='<p align="center">\n  <picture>\n'+
    '    <source media="(max-width: 560px) and (prefers-reduced-motion: reduce)" srcset="静止.webp">\n'+
    '    <source media="(max-width: 560px)" srcset="窄屏.png">\n'+
    '    <source media="(prefers-color-scheme: dark)" srcset="深色.png">\n'+
    '    <img src="图/原图.png" width="248" alt="月亮">\n  </picture>\n</p>';
  const text=source+'\n\n## 说明';
  const load=()=>p.evaluate(text=>loadFile({name:'变化.md',text}),text);
  const receive=(path,width)=>p.evaluate(({path,width})=>{
    const c=document.createElement('canvas');c.width=width;c.height=2;
    receiveImage(path,width?c.toDataURL():null);
  },{path,width});
  const shown=width=>p.waitForFunction(w=>document.querySelector('#paper img')?.naturalWidth===w,width);
  const requested=name=>p.waitForFunction(path=>requests.at(-1)===path,name);
  const img=q('#paper img');
  await load();
  assert.deepEqual(await p.evaluate(()=>requests),['图/原图.png']);
  // A late light reply must not replace the selected dark image.
  await p.evaluate(()=>macSurface.run('mac-ink'));await requested('深色.png');
  await receive('深色.png',5);await shown(5);
  await receive('图/原图.png',3);
  assert.equal(await img.evaluate(el=>el.naturalWidth),5);
  assert.equal(await img.getAttribute('data-path'),'图/原图.png');
  assert.equal(await img.getAttribute('alt'),'月亮');
  assert.equal(await img.evaluate(el=>el.width),248);
  assert.equal(await img.evaluate(el=>el.closest('.block').offsetHeight-el.offsetHeight),0);
  await p.setViewportSize({width:480,height:740});await requested('窄屏.png');
  await receive('窄屏.png',7);await shown(7);
  await p.emulateMedia({reducedMotion:'reduce'});await requested('静止.webp');
  await receive('静止.webp',0);await shown(3);
  await p.setViewportSize({width:850,height:740});await shown(5);
  await p.evaluate(()=>macSurface.run('mac-white'));await shown(3);
  assert.deepEqual(await p.evaluate(()=>requests),['图/原图.png','深色.png','窄屏.png','静止.webp']);
  assert.equal(await p.evaluate(()=>serialized()),text);
  assert.equal(await q('#paper [srcset],#paper source').count(),0);
  assert.equal(await p.evaluate(text=>{
    const wrap=document.createElement('article');
    wrap.innerHTML=call({op:'render',text}).map(b=>b.html).join('');
    projectHeadingAnchors(wrap);
    return wrap.querySelector('img').outerHTML;
  },source),'<img data-path="图/原图.png" alt="月亮" width="248">');
  assert.deepEqual(network,[]);
});
