import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
// One second of silence to exercise the real local decoder and playback clock.
const wav=Buffer.alloc(44+16000);
wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);
wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);
wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(16000,40);
const folder=await mkdtemp(join(tmpdir(),'rill-media-'));
const text='<audio controls src="附件/静%20音.wav"></audio>\n\n<video controls src="https://example.org/clip.mp4"></video>\n\n# 末尾';
try{
  await mkdir(join(folder,'附件'));
  await writeFile(join(folder,'附件/静 音.wav'),wav);
  await writeFile(join(folder,'文稿.md'),text);
  await test(async(p,k,f,q)=>{
    const net=[];p.on('request',r=>{if(/^https?:/.test(r.url()))net.push(r.url())});
    const choose=p.waitForEvent('filechooser');
    await q('#workspace').click();await (await choose).setFiles(folder);
    await q('.workspace-file').click();
    const load=q('#paper .local-media button').first();
    await load.waitFor();assert.equal(await q('#paper audio,#paper video').count(),0);
    await load.click();
    await p.waitForFunction(()=>document.querySelector('audio')?.duration===1);
    assert.equal(await q('audio').evaluate(el=>el.paused),true);
    // Some background engines can leave play() pending indefinitely.
    // A successful call alone does not prove that the clock advanced.
    await q('audio').evaluate(el=>{
      el.play().catch(error=>{el.dataset.failed=error.name});
    });
    await p.waitForFunction(()=>{
      const el=document.querySelector('audio');
      if(el?.dataset.failed)throw Error('Playback failed: '+el.dataset.failed);
      return el?.currentTime>0;
    });
    await q('audio').evaluate(el=>el.pause());
    const download=p.waitForEvent('download');
    await q('#export').click();await q('#export-html').click();
    const html=await readFile(await (await download).path(),'utf8');
    assert.ok(!html.includes('data-media-path')&&!html.includes('附件/')&&!html.includes('<audio'));
    await q('.local-media button').last().click();assert.equal(await f.inputValue(),text.split('\n\n')[0]);
    await k.press('Escape');assert.equal(await p.evaluate(()=>serialized()),text);
    assert.equal(await q('audio').count(),0);assert.deepEqual(net,[]);
  });
}finally{await rm(folder,{recursive:true,force:true})}
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.received=[];window.ipc={postMessage:s=>{const m=JSON.parse(s);if(m.op==='localMedia')received.push(m)}};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const last=()=>p.evaluate(()=>received.at(-1));
  const open=(text,documentId)=>p.evaluate(o=>rillNative(o),{type:'opened',name:'文稿.md',text,documentId});
  const reply=(id,offset,data)=>p.evaluate(o=>rillNative(o),{type:'mediaData',mime:'audio/wav',id,size:wav.length,offset,data:data.toString('base64')});
  await open(text,81);
  const load=q('#paper .local-media button').first();
  assert.equal(await last(),undefined);
  await load.click();
  const req=await last();assert.equal(req.path,'附件/静%20音.wav');
  await reply(req.id,0,wav.subarray(0,8000));
  assert.deepEqual(await last(),{op:'localMedia',id:req.id,offset:8000,documentId:81});
  await reply(req.id,8000,wav.subarray(8000));
  await p.waitForFunction(()=>document.querySelector('audio')?.duration===1);
  await open(text,82);await load.click();const next=await last();
  await open('其他',83);await reply(next.id,0,wav);
  assert.equal(await q('#paper audio').count(),0);

  const embedded='<embed type="audio/wav" src="附件/静%20音.wav" />',frame='<iframe src="演示.mp4"></iframe>';
  const markup=[embedded,frame,'<iframe src="https://example.org/clip.mp4"></iframe>','# 完'].join('\n\n');
  const net=[];p.on('request',r=>{if(/^https?:/.test(r.url()))net.push(r.url())});
  await open(markup,84);
  assert.equal(await q('#paper .local-media').count(),2);
  assert.equal(await q('embed,iframe,object,audio,video').count(),0);
  assert.deepEqual(await last(),next);
  await load.click();
  const embeddedRead=await last();
  assert.equal(embeddedRead.path,'附件/静%20音.wav');
  await reply(embeddedRead.id,0,wav);
  await p.waitForFunction(()=>document.querySelector('audio')?.duration===1);
  assert.ok(await q('audio').evaluate(el=>el.paused&&el.controls&&!el.autoplay));
  const video=q('#paper .local-media[data-media=video]');
  await video.locator('button').first().click();
  const request=await last();
  assert.equal(request.path,'演示.mp4');
  assert.equal(await q('audio,video,iframe,embed').count(),0);
  await reply(request.id,0,wav);
  assert.equal(await q('audio,video,iframe,embed').count(),0);
  await video.locator('button').last().click();
  assert.equal(await f.inputValue(),frame);
  await k.press('Escape');
  assert.equal(await p.evaluate(()=>serialized()),markup);
  assert.deepEqual(net,[]);
});
