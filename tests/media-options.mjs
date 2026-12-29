import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(15000);
  const requests=[];
  p.on('request',req=>{if(/^https?:/.test(req.url()))requests.push(req.url())});
  const video='<video width=240 height="135" muted loop controls><source src="附件/视频.mp4" type="video/mp4"></video>';
  const frame='<iframe width="320" src="本地.webm"></iframe>';
  const sound='<embed src="示例.wav" type="audio/wav" loop>';
  const raw=[video,frame,sound].join('\n\n');
  await p.evaluate(text=>loadFile({name:'静态预览.md',text}),raw);
  assert.equal(await q('#paper .local-media').count(),3);
  assert.equal(await q('iframe,object,audio,video,embed').count(),0);
  const values=await p.evaluate(()=>{
    const snapshot=el=>[el.localName,el.getAttribute('width'),el.getAttribute('height'),
      el.muted,el.defaultMuted,el.loop,el.autoplay,el.controls,el.hasAttribute('playsinline')];
    return Array.from(paper.querySelectorAll('.local-media'),host=>{
      const {media:kind,mediaPath:path}=host.dataset;
      const player=document.createElement(kind);
      setLocalPlayback(player,host);
      const holder=document.createDocumentFragment();
      holder.appendChild(host.cloneNode(false));
      const projection=mediaExportProjection({kind,path},'data:'+kind+'/test;base64,AA==');
      projection.project(holder);projection.finish();
      const offline=holder.querySelector(kind);
      const options=[snapshot(player),snapshot(offline),offline.hasAttribute('muted')];
      const plain=host.cloneNode(false);
      holder.replaceChildren(plain);
      stripDocumentPaths(holder);
      return [...options,plain.outerHTML.includes('data-')];
    });
  });
  for(const [i,want] of [
    ['video','240','135',true,true,true,false,true,true],
    ['video','320',null,false,false,false,false,true,true],
    ['audio',null,null,false,false,true,false,true,false]
  ].entries()){
    assert.deepEqual(values[i],[want,want,want[4],false]);
  }
  await q('.local-media').first().locator('button').last().click();
  assert.equal(await f.inputValue(),video);
  await k.press('Escape');
  assert.equal(await p.evaluate(()=>serialized()),raw);
  assert.deepEqual(requests,[]);
});

await test(async(p,k,f,q)=>{
  const text='<video width=320 height=180 muted><source src="原件/A.webm"><source src="备份/A.mp4"></video>';
  await p.evaluate(text=>loadFile({name:'视频.md',text}),text);
  const selector=q('.local-media select');
  assert.equal(await selector.getAttribute('aria-label'),'视频来源');
  await selector.selectOption('备份/A.mp4');
  assert.equal(await q('audio,video,source').count(),0);
  const [inside,plain]=await p.evaluate(()=>{
    const host=document.querySelector('.local-media'),selected=document.createDocumentFragment();
    selected.append(host.cloneNode(false));
    const media=mediaExportProjection({kind:'video',path:'备份/A.mp4'},'data:video/mp4;base64,AA==');
    media.project(selected);media.finish();
    const player=selected.querySelector('video');
    const copy=document.createDocumentFragment();
    copy.append(host.cloneNode(false));stripDocumentPaths(copy);
    return [[player.width,player.height,player.muted,player.autoplay,player.getAttribute('aria-label')],
      copy.firstChild.outerHTML];
  });
  assert.deepEqual(inside,[320,180,true,false,'视频 · A.mp4']);
  assert.doesNotMatch(plain,/data-|原件|备份/);
  await q('.local-media button').last().click();
  assert.equal(await f.inputValue(),text);
  await k.press('Escape');
  assert.equal(await p.evaluate(()=>serialized()),text);
});
console.log('Explicit local playback and offline projection share muted, loop and dimensions without activating embedded HTML');
