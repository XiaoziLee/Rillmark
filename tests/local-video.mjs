import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
const folder=await mkdtemp(join(tmpdir(),'rill-video-'));
try{
  await test(async(p,k,f,q)=>{
    // Record only an isolated synthetic canvas. No device, microphone,
    // external codec, network, or third-party material is required.
    const bytes=await p.evaluate(async()=>{
      const canvas=document.createElement('canvas');canvas.width=96;canvas.height=64;
      const ctx=canvas.getContext('2d'),parts=[],stream=canvas.captureStream(20);
      const recorder=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8'});
      recorder.ondataavailable=e=>parts.push(e.data);
      const stopped=new Promise(resolve=>recorder.onstop=resolve);
      recorder.start();
      for(let i=0;i<14;i++){
        ctx.fillStyle='#de402a';ctx.fillRect(0,0,48,64);
        ctx.fillStyle='#185acf';ctx.fillRect(48,0,48,64);
        ctx.fillStyle='#ffffff';ctx.fillRect(i,0,2,2);
        await new Promise(resolve=>setTimeout(resolve,52));
      }
      recorder.stop();await stopped;stream.getTracks().forEach(t=>t.stop());
      return Array.from(new Uint8Array(await new Blob(parts).arrayBuffer()));
    });
    assert.ok(bytes.length>100);
    await writeFile(join(folder,'画面.webm'),Buffer.from(bytes));
    const source='<video controls muted loop width="240" height=160><source src="画面.webm" type="video/webm"></video>';
    await writeFile(join(folder,'预览.md'),source);
    const choice=p.waitForEvent('filechooser');await q('#workspace').click();await (await choice).setFiles(folder);
    await q('.workspace-file').click();await q('#paper .local-media button').first().click();
    await p.waitForFunction(()=>document.querySelector('#paper video')?.videoWidth===96);
    const video=q('#paper video');
    assert.deepEqual(await video.evaluate(v=>[v.videoHeight,v.paused,v.controls,v.hasAttribute('playsinline')]),[64,true,true,true]);
    assert.deepEqual(await video.evaluate(v=>[v.muted,v.defaultMuted,v.loop,v.width,v.height,v.clientWidth]),
      [true,true,true,240,160,240]);
    await video.evaluate(v=>{v.play().catch(e=>{v.dataset.failed=e.name})});
    await p.waitForFunction(()=>{
      const v=document.querySelector('#paper video');
      if(v?.dataset.failed)throw Error('Video playback failed: '+v.dataset.failed);
      return v?.currentTime>.1;
    });
    const [red,blue]=await video.evaluate(v=>{
      v.pause();
      const canvas=document.createElement('canvas');canvas.width=96;canvas.height=64;
      const ctx=canvas.getContext('2d');ctx.drawImage(v,0,0);
      return [16,80].map(x=>[...ctx.getImageData(x,32,1,1).data]);
    });
    assert.ok(red[0]>180&&red[2]<80&&blue[2]>155&&blue[0]<60);
    const pending=p.waitForEvent('download');
    await q('#export').click();await q('#export-media').click();
    await q('#media-export button').last().click();
    const content=await readFile(await (await pending).path(),'utf8');
    const item=await p.evaluate(html=>{
      const player=new DOMParser().parseFromString(html,'text/html').querySelector('video');
      return [player.controls,player.hasAttribute('playsinline'),
        !('playsInline' in player)||player.playsInline,player.autoplay,player.defaultMuted,player.loop,player.width,player.height,player.getAttribute('src')];
    },content);
    assert.deepEqual(item,[true,true,true,false,true,true,240,160,'data:video/webm;base64,'+Buffer.from(bytes).toString('base64')]);
    assert.equal(await p.evaluate(()=>serialized()),source);
  });
}finally{await rm(folder,{recursive:true,force:true})}
