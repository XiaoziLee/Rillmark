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

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.received=[];window.ipc={postMessage:s=>{const m=JSON.parse(s);if(m.op==='localMedia')received.push(m)}};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const last=()=>p.evaluate(()=>received.at(-1));
  const open=(text,documentId)=>p.evaluate(o=>rillNative(o),{type:'opened',name:'文稿.md',text,documentId});
  const reply=(id,offset,data)=>p.evaluate(o=>rillNative(o),{type:'mediaData',mime:'audio/wav',id,size:wav.length,offset,data:data.toString('base64')});
  const load=q('#paper .local-media button').first();
  const net=[];p.on('request',r=>{if(/^https?:/.test(r.url()))net.push(r.url())});
  const group='<audio loop>\r\n<source src="原件/一.wav"><source src="另存/A&amp;B.wav" type="audio/wav">\r\n</audio>';
  await open(group,85);
  const choose=q('#paper .local-media select');
  assert.deepEqual(await choose.locator('option').allTextContents(),['原件/一.wav','另存/A&B.wav']);
  assert.equal(await last(),undefined);
  await load.click();
  const old=await last();
  assert.equal(old.path,'原件/一.wav');
  await choose.selectOption({index:1});
  assert.deepEqual(await last(),old);
  assert.ok(await load.isEnabled());
  await load.click();
  const selected=await last();
  assert.equal(selected.path,'另存/A&B.wav');
  await reply(old.id,0,wav);
  assert.equal(await q('audio').count(),0);
  await reply(selected.id,0,wav);
  await p.waitForFunction(()=>document.querySelector('audio')?.duration===1);
  assert.deepEqual(await p.evaluate(()=>[localPlayer.loaded()?.path,localPlayer.loaded()?.element.loop,dirty]),
    ['另存/A&B.wav',true,false]);
  await choose.selectOption({index:0});
  assert.equal(await q('audio').count(),0);
  assert.deepEqual(await last(),selected);
  assert.equal(await p.evaluate(()=>serialized()),group);
  assert.deepEqual(net,[]);
});

const dir=await mkdtemp(join(tmpdir(),'rillmark-media-'));
const tag='<audio src="私有/测试.wav" controls></audio>';
try{
  await mkdir(join(dir,'私有'));
  await writeFile(join(dir,'私有','测试.wav'),wav);
  for(const large of [false,true]){
    const gap=large?'~~~md\n'+'x'.repeat(2100000)+'\n~~~':'# 声音';
    const groupTag='<audio loop><source src="其他/未选择.mp3"><source src="私有/测试.wav"></audio>';
    const source=[groupTag,tag,'<video controls src="私有/其他.mp4"></video>',gap,tag].join('\n\n');
    await writeFile(join(dir,'稿.md'),source);
    await test(async(p,k,f,q)=>{
      p.setDefaultTimeout(15000);
      const requests=[];
      p.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())});
      const pick=p.waitForEvent('filechooser');await q('#workspace').click();await (await pick).setFiles(dir);
      await q('.workspace-file').click();await q('#paper .local-media button').first().waitFor();
      assert.equal(await p.evaluate(()=>state.large),large);
      await q('#export').click();assert.ok(await q('#export-media').isHidden());await k.press('Escape');
      const ordinary=p.waitForEvent('download',{timeout:40000});
      await q('#export').click();await q(large?'#export-stream-html':'#export-html').click();
      const plain=await readFile(await (await ordinary).path(),'utf8');
      assert.doesNotMatch(plain,/data-media-|<audio|<video|私有\/|其他\//);
      const choices=q('#paper .local-media select');
      await choices.selectOption({index:1});
      assert.equal(await q('audio,video').count(),0);
      await q('#paper .local-media button').first().click();
      await p.waitForFunction(()=>document.querySelector('audio')?.duration===1);
      const open=async()=>{await q('#export').click();await q('#export-media').click()};
      await open();await k.press('Escape');assert.ok(await q('#media-export').isHidden());
      const pending=p.waitForEvent('download',{timeout:40000});
      await open();await q('#media-export button').last().click();
      const result=await pending,path=await result.path(),html=await readFile(path,'utf8');
      assert.ok(!html.includes('未选择.mp3')&&!html.includes('其他/')&&!html.includes('data-media-alternatives'));
      assert.ok(html.includes('音频 · 测试.wav'));
      assert.equal(html.match(/<audio\b/g)?.length,1);
      assert.equal(html.match(/data:audio\//g)?.length,1);
      assert.ok(html.includes(wav.toString('base64')));
      assert.match(html,/href="#rm-included-media"/);
      assert.ok(!html.includes('私有/')&&!html.includes('data-media-path')&&!html.includes('<video'));
      assert.match(html,/media-src data:/);
      assert.ok(!await p.evaluate(()=>dirty));
      assert.doesNotMatch(html,/<script\b/);
      const offline=join(dir,'预览.html');
      await writeFile(offline,html);
      await p.goto(pathToFileURL(offline).href,{waitUntil:'domcontentloaded'});
      await p.waitForFunction(()=>document.querySelector('audio')?.duration===1);
      assert.deepEqual(await q('audio').evaluate(el=>[el.paused,el.autoplay,el.controls,el.loop]),[true,false,true,true]);
      assert.deepEqual(requests,[]);
    });
  }
}finally{await rm(dir,{recursive:true,force:true})}
console.log('Local audio alternatives cancel stale reads and embed only the selected bytes on short and large documents');
