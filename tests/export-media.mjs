import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {test} from './browser.mjs';

const wav=Buffer.alloc(44+16000);
wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);
wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);
wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(16000,40);
const dir=await mkdtemp(join(tmpdir(),'rillmark-media-'));
const tag='<audio src="私有/测试.wav" controls></audio>';
try{
  await mkdir(join(dir,'私有'));
  await writeFile(join(dir,'私有','测试.wav'),wav);
  for(const large of [false,true]){
    const gap=large?'~~~md\n'+'x'.repeat(2100000)+'\n~~~':'# 声音';
    const source=[tag,'<video controls src="私有/其他.mp4"></video>',gap,tag].join('\n\n');
    await writeFile(join(dir,'稿.md'),source);
    await test(async(p,k,f,q)=>{
      p.setDefaultTimeout(15000);
      const requests=[];
      p.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())});
      const pick=p.waitForEvent('filechooser');await q('#workspace').click();await (await pick).setFiles(dir);
      await q('.workspace-file').click();await q('#paper .local-media button').first().waitFor();
      assert.equal(await p.evaluate(()=>state.large),large);
      await q('#export').click();assert.ok(await q('#export-media').isHidden());await k.press('Escape');
      await q('#paper .local-media button').first().click();
      await p.waitForFunction(()=>document.querySelector('audio')?.duration===1);
      const open=async()=>{await q('#export').click();await q('#export-media').click()};
      await open();await k.press('Escape');assert.ok(await q('#media-export').isHidden());
      const pending=p.waitForEvent('download',{timeout:40000});
      await open();await q('#media-export button').last().click();
      const result=await pending,path=await result.path(),html=await readFile(path,'utf8');
      assert.equal(html.match(/<audio\b/g)?.length,1);
      assert.equal(html.match(/data:audio\//g)?.length,1);
      assert.ok(html.includes(wav.toString('base64')));
      assert.match(html,/href="#rm-included-media"/);
      assert.ok(!html.includes('私有/')&&!html.includes('data-media-path')&&!html.includes('<video'));
      assert.match(html,/media-src data:/);
      assert.ok(!await p.evaluate(()=>dirty));
      const offline=join(dir,'预览.html');
      await writeFile(offline,html);
      await p.goto(pathToFileURL(offline).href);
      await p.waitForFunction(()=>document.querySelector('audio')?.duration===1);
      assert.deepEqual(await q('audio').evaluate(el=>[el.paused,el.autoplay,el.controls]),[true,false,true]);
      // Do not let an unresolved play() promise stall a release run.
      // A player must actually advance before the page timeout.
      await q('audio').evaluate(el=>{
        el.play().catch(error=>{el.dataset.failed=error.name});
      });
      await p.waitForFunction(()=>{
        const el=document.querySelector('audio');
        if(el?.dataset.failed)throw Error('Playback failed: '+el.dataset.failed);
        return el?.currentTime>0;
      });
      await q('audio').evaluate(el=>el.pause());
      assert.deepEqual(requests,[]);
    });
  }
}finally{await rm(dir,{recursive:true,force:true})}
console.log('Explicit offline media export packages one decoded silent WAV, preserves links and opt-in controls on short and long documents');
