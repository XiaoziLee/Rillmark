// Offline GFM layout check. Pandoc generates HTML, WebKit checks the four demo variants.
import {browserType} from '../browser.mjs'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {writeFileSync,mkdirSync,existsSync,readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
const chinese=process.argv.includes('--zh')
const source=chinese?'README.zh-CN.md':'README.md'
const doc=execFileSync('pandoc',['--from=gfm','--to=html5','--wrap=none',source],{encoding:'utf8'})
mkdirSync('test-results',{recursive:true})
const out='test-results/'+source.replace('.md','.html')
writeFileSync(out,`<!doctype html>
<html lang="${chinese?'zh-CN':'en'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><base href="../">
<title>Rillmark</title>
<style>
:root{color-scheme:light dark;--ink:#1f2328;--link:#0969da;--sub:#59636e;--tint:#f6f8fa;--sep:#d1d9e0;--bg:white}
@media(prefers-color-scheme:dark){:root{--bg:#0d1117;--ink:#f0f6fc;--link:#4493f8;--sub:#9198a1;--tint:#151b23;--sep:#3d444d}}
body{font:16px/1.52 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;max-width:926px;margin:0 auto;padding:32px;color:var(--ink);background:var(--bg);overflow-wrap:break-word}
a{color:var(--link);text-decoration:none}a:hover{text-decoration:underline}
img{max-width:100%;height:auto}
p,ul{margin:0 0 16px}h1,h2,h3{font-weight:600;line-height:1.25;margin:24px 0 16px}
h1,h2{border-bottom:1px solid var(--sep);padding-bottom:.3em}h1{font-size:2em;margin-top:0}h2{font-size:1.5em}
ul{padding-left:2em}li+li{margin-top:6px}
code{padding:.2em .4em;background:var(--tint);border-radius:6px;font:90% ui-monospace,monospace}
@media(max-width:560px){body{padding:20px 16px;font-size:15px}}
</style><body>${doc}</body></html>`)
const browser=await browserType.launch()
try{
  for(const colorScheme of ['light','dark'])for(const width of [1000,768,390,320]){
    for(const reducedMotion of ['reduce','no-preference']){
      const page=await browser.newPage({viewport:{width,height:900},colorScheme,reducedMotion})
      await page.goto(pathToFileURL(out).href)
      const state=await page.evaluate(async()=>{
        const images=Array.from(document.images)
        await Promise.all(images.map(i=>i.decode()))
        const links=Array.from(document.links)
        const top=links.slice(0,3).map(a=>a.getBoundingClientRect().top)
        return {width:document.documentElement.scrollWidth,
          images:images.map(e=>e.currentSrc.split('/').at(-1)),
          links:links.filter(a=>a.protocol==='file:').map(a=>decodeURIComponent(new URL(a.href).pathname)),
          downloads:links.filter(a=>a.protocol!=='file:').map(a=>a.href),
          nav:Math.max(...top)-Math.min(...top)<3}
      })
      const id=colorScheme+(width<=560?'-narrow':'')+(reducedMotion==='reduce'?'-still':'')
      assert.deepEqual(state.images,['rillmark-'+colorScheme+'.png',(chinese?'echo-':'echo-en-')+id+'.webp'])
      assert.equal(state.width,width)
      assert.ok(state.nav)
      for(const link of state.links)assert.ok(existsSync(link),link)
      assert.equal(state.downloads.length,2)
      const version=readFileSync('Cargo.toml','utf8').match(/^version = "([^"]+)"/m)[1]
      assert.deepEqual(state.downloads,['arm64','x86_64'].map(arch=>
        `https://github.com/XiaoziLee/Rillmark/releases/download/v${version}-macos-${arch}/Rillmark-${version}-macOS-${arch}.zip`))
      if(width===1000||width===390)await page.screenshot({path:'test-results/'+source.replace('.md','-')+id+'.png',fullPage:true})
      await page.close()
    }
    console.log(colorScheme,width,'animated and static images, navigation, local links and page width OK')
  }
}finally{await browser.close()}
