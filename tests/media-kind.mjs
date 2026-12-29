import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async p=>{
  const result=await p.evaluate(async()=>{
    const doc={webkitRelativePath:'书/文稿.md'},files=new Map();
    workspaceMedia.set(doc,files);
    const load=async(name,header,kind,type='')=>{
      const file=new File([header],name,{type});
      files.set('书/'+name,file);
      const blob=await localMediaFile(doc,name,kind);
      return blob?[blob.type,blob.size]:null;
    };
    return [
      await load('语音.WAV','RIFF1234WAVE','audio'),
      await load('电影.mp4','1234ftypisom','video'),
      await load('声音.oga','OggS12345678','audio','application/octet-stream'),
      await load('电影.mp4','1234ftypisom','audio'),
      await load('不是音乐.wav','RIFF1234WEBP','audio','audio/wav'),
      await load('短.wav','RIFF','audio'),
      await load('../跳出.wav','RIFF1234WAVE','audio'),
      await load('%2e%2e/越界.wav','RIFF1234WAVE','audio')
    ];
  });
  assert.deepEqual(result,[['audio/wav',12],['video/mp4',12],['audio/ogg',12],null,null,null,null,null]);
});
console.log('Rust container identification handles missing MIME without accepting invalid, mismatched or unscoped media');
