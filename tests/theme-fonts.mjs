import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,writeFile,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

await test(async(p,k,f,q)=>{
  const requests=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())});
  const font=await readFile('assets/lm-math/latinmodern-math.otf');
  const raw=path=>'@font-face{font-family:"Private Book";src:url("'+path+'") format("opentype")}p{font-family:"Private Book",serif}';
  const css=path=>({name:'正文.css',mimeType:'text/css',buffer:Buffer.from(raw(path))});
  const open=async()=>{await q('#view').click();await q('#local-themes').click()};
  const load=()=>p.evaluate(()=>loadFile({name:'预览.md',text:'# 文稿\n\n123 abc\n\n正文'}));
  const hasFace=()=>p.waitForFunction(()=>[...document.fonts].some(face=>face.family.startsWith('RillmarkLocal')&&face.status==='loaded'));
  const family=()=>q('#paper p').first().evaluate(n=>getComputedStyle(n).fontFamily);
  await load();await open();
  const input=q('#local-input');
  await input.setInputFiles([css('书.otf'),{name:'书.otf',mimeType:'font/otf',buffer:font}]);
  await hasFace();assert.match(await family(),/RillmarkLocal0Family0/);
  assert.match(await q('#local-list').textContent(),/1 个字体/);
  assert.doesNotMatch(await p.evaluate(()=>captureLocalThemeCSS()),/Private Book|RillmarkLocal|font-face|url|书.otf/);
  assert.match(await p.evaluate(()=>captureLocalThemeCSS()),/font-family:serif/);
  await input.setInputFiles(css('http://invalid.example/test.otf'));
  await p.waitForFunction(()=>document.querySelector('#theme-library [role=status]').textContent.includes('未更改'));
  assert.match(await family(),/RillmarkLocal/);
  await k.press('Escape');await p.reload();await q('body[data-ready]').waitFor();
  await load();await hasFace();assert.match(await family(),/RillmarkLocal/);
  await open();await q('#local-enabled').uncheck();
  assert.doesNotMatch(await family(),/RillmarkLocal/);
  assert.equal(await p.evaluate(()=>[...document.fonts].some(f=>f.family.startsWith('RillmarkLocal'))),false);
  await q('#local-list button').click();
  const dir=await mkdtemp(join(tmpdir(),'rillmark-theme-'));
  try{
    await mkdir(join(dir,'type'));
    await writeFile(join(dir,'type','local.otf'),font);
    await writeFile(join(dir,'正文.css'),raw('type/local.otf'));
    await writeFile(join(dir,'其他.txt'),'不读取无关内容');
    await q('#local-directory').setInputFiles(dir);
    await hasFace();
    assert.match(await family(),/RillmarkLocal/);
    const storage=await p.evaluate(()=>localStorage.getItem('rillmark.localThemes').includes('不读取无关内容'));
    assert.equal(storage,false);
    await q('#local-list button').click();
    assert.doesNotMatch(await family(),/RillmarkLocal/);
    assert.deepEqual(requests,[]);
  }finally{await rm(dir,{recursive:true})}
},{width:360,height:630});
