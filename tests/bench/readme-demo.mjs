// Record the real editor from the local build, with only a landscape behind it.
// Requires the WebP command-line tools. Frames are held by key, not by wall time.
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {browserType} from '../browser.mjs';

const chinese=process.argv.includes('--zh');
const out=chinese?'test-results/valley':'test-results/valley-en';
const stem=chinese?'echo-':'echo-en-';
mkdirSync(out,{recursive:true});
const name=chinese?'山谷里的回声.md':'Echo.md',sample=readFileSync('docs/'+name,'utf8').trimEnd();
const [opening,rest]=sample.split('\n\n### ');
const [question,answer]=rest.split('\n\n> ');
const formula=opening.match(/\\\((.+?)\\\)/)[1];
const frame=out+'/frame.html';
writeFileSync(frame,`<!doctype html><meta charset="utf-8">
<style>
  :root{color-scheme:light dark}
  body{height:100vh;margin:0;display:grid;place-items:center;overflow:hidden}
  main{position:fixed;inset:0;z-index:-1;border-radius:16px;background:url(../../docs/art/valley.svg) center/100% 100% no-repeat}
  iframe{width:664px;height:358px;border:0;border-radius:12px;
    box-shadow:0 15px 38px -9px #061a2191,0 3px 9px #16373929,0 0 0 1px #1c39311c}
  @media (max-width:560px){
    main{border-radius:12px}
    iframe{width:336px;height:418px}
  }
  @media(prefers-color-scheme:dark){
    iframe{box-shadow:0 18px 39px -8px #050d18b3,0 0 0 1px #fff3}
  }
</style>
<main></main><iframe title="Rillmark" src="../../dist/index.html"></iframe>`);

async function logotype(browser,colorScheme){
  const page=await browser.newPage({viewport:{width:352,height:88},deviceScaleFactor:3,colorScheme});
  await page.setContent(`<!DOCTYPE html><style>
    body{display:flex;align-items:center;justify-content:center;height:100vh;margin:0;color:#1e3335}
    svg{margin-right:12px;fill:#166f69}
    span{font:600 62px/1 "Baskerville",serif;letter-spacing:-1.4px}
    @media(prefers-color-scheme:dark){body{color:#eef6f4}svg{fill:#79cabe}}
  </style>
  <svg width="64" height="64" viewBox="0 0 64 64">
    <circle cx="42" cy="14" r="7" fill="#ec9065"/>
    <path d="M2 26Q13 11 31 22T62 20Q51 39 31 29T2 26M2 38Q13 23 31 34T62 32Q51 51 31 41T2 38M2 50Q13 35 31 46T62 44Q51 63 31 53T2 50"/>
  </svg><span>Rillmark</span>`);
  const label=await page.locator('span').boundingBox();
  assert.ok(label.x+label.width<344);
  await page.screenshot({omitBackground:true,path:out+'/rillmark-'+colorScheme+'.png'});
  await page.close();
}

async function record(browser,colorScheme,narrow){
  const id=colorScheme+(narrow?'-narrow':'');
  const viewport=narrow?{width:392,height:512}:{width:960,height:476};
  const page=await browser.newPage({viewport,colorScheme,deviceScaleFactor:2,reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.setDefaultTimeout(5000);
  await page.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await page.goto(pathToFileURL(frame).href);
  const editor=page.frames().find(f=>f.url().endsWith('/dist/index.html'));
  await editor.waitForSelector('body[data-ready]');
  // Show the manuscript and writing tools without the localized count label.
  if(!chinese)await editor.addStyleTag({content:'#count {visibility:hidden!important}'});
  await editor.evaluate(({name,text})=>rillNative({type:'opened',documentId:1,name,text}),{name,text:opening});
  await editor.evaluate(()=>document.fonts.ready.then(()=>true));
  const args=['-loop','2','-min_size'],key=page.keyboard;
  let i=0;
  const capture=async duration=>{
    // The editor defers document statistics during typing. Capture the
    // result for this exact source, never the previous word count.
    if(i>0){
      const expected=await editor.evaluate(()=>formatDocumentCount(call({op:'stats',text:state.text}).words)+' 字');
      await editor.waitForFunction(value=>document.querySelector('#count').textContent===value,expected);
    }
    const path=out+'/'+id+'-'+(i++)+'.png';
    await editor.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
    assert.deepEqual(await editor.evaluate(()=>{
      const float=document.querySelector('.mac-tex-float');
      return [scrollPane.scrollTop,scrollPane.scrollWidth===scrollPane.clientWidth,
        !float||float.getBoundingClientRect().bottom<innerHeight-24];
    }),[0,true,true],path);
    await page.screenshot({path,omitBackground:true,animations:'disabled',caret:'initial'});
    args.push('-d',String(duration),'-lossless','-m','3',path);
    return path;
  };
  const current=()=>editor.evaluate(()=>serialized());
  await editor.locator('#paper mfrac').click();
  await page.mouse.move(2,2);
  await editor.locator('.mac-tex-float mfrac').waitFor();
  assert.equal(await editor.evaluate(()=>{const f=active.field;return f.value.slice(f.selectionStart,f.selectionEnd)}),formula);
  assert.equal(await current(),opening);
  await editor.waitForFunction(()=>document.querySelector('#count')?.textContent.startsWith('选中 '));
  await capture(1750);
  await key.press('Meta+ArrowDown');
  await key.press('Enter');
  assert.equal(await current(),opening+'\n\n');
  await capture(300);
  for(const char of '### '){await key.type(char);await capture(char===' '?520:185)}
  const heading=editor.locator('.mac-structured h3');
  assert.equal(await heading.textContent(),'### ');
  const chunks=(line,zh)=>chinese?zh:line.match(/\S+\s*/g);
  const words=chunks(question,['为什么','要','除以','二？']);
  for(const [index,word] of words.entries()){
    await key.insertText(word);await capture(index===words.length-1?840:245);
  }
  await key.press('Enter');
  assert.equal(await editor.locator('#paper h3').textContent(),question);
  await capture(590);
  await key.type('>');await capture(280);await key.press('Space');
  assert.ok(await editor.locator('.mac-structured blockquote').isVisible());
  await capture(550);
  for(const word of chunks(answer,['两秒里，','声音','走了','一个','来回。'])){
    await key.insertText(word);await capture(270);
  }
  await key.press('Escape');
  assert.equal(await current(),sample);
  assert.equal(await editor.locator('#paper blockquote').textContent().then(s=>s.trim()),answer);
  assert.deepEqual(errors,[]);
  const still=await capture(3200);
  // Reproduce the README's follow-up exercise in the finished document.
  const replacement='\\frac{340\\times 3}{2}=510';
  assert.ok(readFileSync(chinese?'README.zh-CN.md':'README.md','utf8').includes(replacement));
  await editor.locator('#paper mfrac').click();
  await key.insertText(replacement);
  await editor.locator('.mac-tex-float mfrac').waitFor();
  assert.equal(await current(),sample.replace(formula,replacement));
  await key.press('Escape');
  assert.equal(await editor.locator('#paper mfrac').count(),1);
  await key.press('Meta+z');
  assert.equal(await current(),sample);
  assert.deepEqual(errors,[]);
  await page.close();
  execFileSync('cwebp',['-quiet','-lossless',still,'-o',out+'/'+stem+id+'-still.webp']);
  execFileSync('img2webp',[...args,'-o',out+'/'+stem+id+'.webp'],{stdio:'pipe'});
  console.log(id,i,'states, title and quote typed, TeX selected, Markdown matches the sample');
}

const browser=await browserType.launch();
try{
  for(const colorScheme of ['light','dark']){
    await logotype(browser,colorScheme);
    for(const narrow of [false,true])await record(browser,colorScheme,narrow);
  }
}finally{await browser.close()}
