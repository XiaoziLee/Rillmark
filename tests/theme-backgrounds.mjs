import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const open=async q=>{await q('#view').click();await q('#local-themes').click()};
const load=p=>p.evaluate(()=>loadFile({name:'正文.md',text:'# 题目\n\n编辑段落 🌤️'}));
const css=(name,source)=>({name,buffer:Buffer.from(source),mimeType:'text/css'});
async function png(p,name,color){
  const data=await p.evaluate(color=>{
    const c=document.createElement('canvas'),ctx=c.getContext('2d');
    c.width=c.height=20;ctx.fillStyle=color;ctx.fillRect(0,0,20,20);
    return c.toDataURL().split(',')[1];
  },color);
  return {name,buffer:Buffer.from(data,'base64'),mimeType:'image/png'};
}
const style=q=>q('#scroll').evaluate(n=>{
  const s=getComputedStyle(n);
  return {image:s.backgroundImage,size:s.backgroundSize,position:s.backgroundPosition,repeat:s.backgroundRepeat};
});
const pixel=async q=>q('#scroll').evaluate(async n=>{
  const url=getComputedStyle(n).backgroundImage.match(/url\(["']?(blob:[^"')]+)/)?.[1];
  if(!url)return null;
  const el=new Image();el.src=url;await el.decode();
  const ctx=document.createElement('canvas').getContext('2d');
  ctx.drawImage(el,0,0);
  return [...ctx.getImageData(0,0,1,1).data];
});
const ready=async p=>p.waitForFunction(()=>!document.querySelector('#local-add').disabled);
const picture='#write{background-image:url("私藏.png");background-size:contain;background-position:right;background-repeat:repeat-y}';
const red=[255,0,0,255],blue=[0,0,255,255];

await test(async(p,k,f,q)=>{
  await p.emulateMedia({colorScheme:'light'});
  await load(p);
  await q('#paper p').click();
  await f.evaluate(n=>{n.setSelectionRange(0,4,'backward');window.held=n});
  const redPic=await png(p,'私藏.png','#f00'),bluePic=await png(p,'深蓝.png','#00f');
  await open(q);
  const choose=q('#local-input');
  await choose.setInputFiles([css('晨光.css',picture+'h1{color:#777}'),redPic]);
  await ready(p);
  assert.match(await q('#local-list').textContent(),/背景图/);
  assert.deepEqual(await pixel(q),red);
  const preview=await style(q);
  assert.match(preview.size,/contain/);assert.match(preview.repeat,/repeat-y/);
  assert.match(preview.position,/100%|right/);
  assert.equal(await q('body>header').evaluate(n=>getComputedStyle(n).backgroundImage),'none');
  assert.equal(await q('#paper h1').evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(255, 255, 255)');
  assert.equal(await q('#paper .editing').evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(255, 255, 255)');
  await q('#local-close').click();
  assert.deepEqual(await f.evaluate(n=>[n===held,n===document.activeElement,n.selectionStart,n.selectionEnd,n.selectionDirection]),
    [true,true,0,4,'backward']);
  await q('#source').click();assert.equal((await style(q)).image,'none');
  await q('#source').click();assert.deepEqual(await pixel(q),red);
  await open(q);
  await choose.setInputFiles([css('base.user.css','body{background-image:none}'),
    css('晨光.user.css','article{background:url(深蓝.png)}'),bluePic]);await ready(p);
  assert.deepEqual(await pixel(q),blue);
  const entry=name=>q('#local-list label').filter({hasText:name}).locator('input');
  await entry('晨光.user.css').uncheck();assert.equal(await pixel(q),null);
  await entry('base.user.css').uncheck();assert.deepEqual(await pixel(q),red);
  await q('#local-enabled').uncheck();assert.equal(await pixel(q),null);
  assert.equal(await q('#local-document-background').count(),0);
  await q('#local-enabled').check();assert.deepEqual(await pixel(q),red);
  await q('#local-dark').selectOption('晨光.css');
  await q('#local-light').selectOption('');assert.equal(await pixel(q),null);
  await k.press('Escape');
  await p.emulateMedia({colorScheme:'dark'});
  await p.waitForFunction(()=>document.documentElement.dataset.palette==='dark');
  assert.deepEqual(await pixel(q),red);
  await p.reload();await q('body[data-ready]').waitFor();await load(p);
  assert.deepEqual(await pixel(q),red);
  await open(q);
  await choose.setInputFiles(css('晨光.css','h1{color:#abc}'));await ready(p);
  assert.equal(await pixel(q),null);
  assert.ok(await q('#theme-library').evaluate(n=>n.scrollWidth<=n.clientWidth));
},{width:360,height:640});

await test(async(p,k,f,q)=>{
  const requests=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())});
  const redPic=await png(p,'私藏.png','#f00'),bluePic=await png(p,'私藏.png','#00f');
  const dir=await mkdtemp(join(tmpdir(),'rm-themes-'));
  const chosen=join(dir,'本地','纹理','私藏.png'),other=join(dir,'别处','纹理','私藏.png');
  const text='#write{background-image:url("纹理/私藏.png")}h1{color:#183450}';
  try{
    for(const d of ['本地','别处'])await mkdir(join(dir,d,'纹理'),{recursive:true});
    await writeFile(join(dir,'本地','试用.css'),text);
    await writeFile(other,bluePic.buffer);
    await load(p);await open(q);
    const status=q('#theme-library [role=status]'),directory=q('#local-directory');
    await directory.setInputFiles(dir);await ready(p);
    assert.match(await status.innerText(),/未更改/);assert.equal(await pixel(q),null);
    await writeFile(chosen,redPic.buffer);
    await directory.setInputFiles(dir);await ready(p);
    assert.deepEqual(await pixel(q),red);
    const saved=await p.evaluate(()=>localStorage.getItem('rillmark.localThemes'));
    assert.doesNotMatch(saved,/纹理|私藏|别处|url\(/);
    const choose=q('#local-input');
    for(const source of ['p{background-image:url("私藏.png")}','body{background-image:url("https://host.invalid/x.png")}',
      'body{background:url(file:///tmp/p.png)}','body{background-image:local}','body{background-image:url(../x.png)}',
      'body{background-image:url("./x.svg")}','body{background-image:url("私藏.png") !important}',
      'body{background-image:url("私藏.png");background-size:10000px}',
      'body{background-image:url("私藏.png");position:fixed}','body{background:url("私藏.png"), url(x.png)}']){
      await choose.setInputFiles([css('试用.css',source),redPic]);await ready(p);
      assert.match(await status.innerText(),/未更改/,source);
      assert.equal(await p.evaluate(()=>localStorage.getItem('rillmark.localThemes')),saved);
    }
    await choose.setInputFiles([css('试用.css',picture),{...redPic,buffer:Buffer.from('不是图片')}]);
    await ready(p);assert.match(await status.innerText(),/未更改/);
    assert.deepEqual(await pixel(q),red);assert.deepEqual(requests,[]);
    await k.press('Escape');
    await p.emulateMedia({media:'print'});
    assert.equal((await style(q)).image,'none');
    await p.emulateMedia({media:'screen'});
    assert.deepEqual(await pixel(q),red);
    await q('#export').click();await q('#html-options').click();
    await q('#html-settings [name=theme]').selectOption('reader');
    await q('#html-settings [name=custom]').check();
    await q('#html-settings [type=submit]').click();
    const download=p.waitForEvent('download');
    await q('#export').click();await q('#export-html').click();
    const html=await readFile(await (await download).path(),'utf8');
    assert.match(html,/color:#183450/);
    assert.doesNotMatch(html,/私藏|纹理|试用\.css|blob:|background-image:local|local-document-background/);
    assert.ok(!html.includes(JSON.parse(saved).files[0].background));
    await open(q);await q('#local-list button').click();
    assert.equal(await pixel(q),null);
    assert.deepEqual(await readFile(chosen),redPic.buffer);
    assert.deepEqual(await readFile(other),bluePic.buffer);
    assert.equal(await readFile(join(dir,'本地','试用.css'),'utf8'),text);
    await p.evaluate(raw=>{
      const data=JSON.parse(raw);
      data.files[0].background='https://host.invalid/changed.png';
      localStorage.setItem('rillmark.localThemes',JSON.stringify(data));
    },saved);
    await p.reload();await q('body[data-ready]').waitFor();await load(p);
    assert.equal(await pixel(q),null);assert.deepEqual(requests,[]);
  }finally{await rm(dir,{recursive:true,force:true})}
});
console.log('Local theme backgrounds · layers, restore, literal paths, selection, private export and removal OK');
