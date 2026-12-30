// Keep README badges local. The published build can lag behind Cargo.toml.
import {mkdirSync,readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {browserType} from '../browser.mjs';
import {streamMark} from '../helpers/readme-mark.mjs';
import {writeSample} from '../helpers/sample-png.mjs';

const readme=readFileSync('README.md','utf8');
const version=readme.match(/releases\/download\/v(\d+\.\d+\.\d+)-macos-/)?.[1];
assert.ok(version);
mkdirSync('test-results/brand',{recursive:true});
const browser=await browserType.launch();
try{
  const page=await browser.newPage({viewport:{width:440,height:160},deviceScaleFactor:3});
  await page.setContent(`<!doctype html><meta charset="utf-8">
    <style>
      body{margin:0}
      svg{display:block;width:92px;height:92px;fill:#166f69}
      @media(prefers-color-scheme:dark){svg{fill:#79cabe}}
      main{display:flex;gap:7px;width:max-content;color:white;font:600 11.5px/22px -apple-system,sans-serif}
      div{display:flex;overflow:hidden;border-radius:5px;background:#34444f}
      span,b{padding:0 7px;white-space:nowrap}
      span{font-weight:500}b{font-weight:600}
    </style>
    ${streamMark}
    <main>
      <div><span>preview</span><b style="background:#087569">${version}</b></div>
      <div><span>macOS</span><b style="background:#265d98">13+</b></div>
      <div><span>core</span><b style="background:#a54a28">Rust</b></div>
    </main>`);
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
  const capture=async(selector,name)=>{
    const target=page.locator(selector);
    const {width,height}=await target.boundingBox();
    assert.ok(width<=300&&height<=92);
    await writeSample('brand/'+name+'.png',await target.screenshot({omitBackground:true}));
    console.log(name,Math.round(width),height);
  };
  for(const colorScheme of ['light','dark']){
    await page.emulateMedia({colorScheme});
    await capture('svg','stream-'+colorScheme);
  }
  await capture('main','mac-preview');
}finally{await browser.close()}
