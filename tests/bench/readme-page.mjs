// Preview both GitHub Markdown pages locally, including in-page navigation.
import {browserType} from '../browser.mjs'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {writeFileSync,mkdirSync,existsSync,readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
const chinese=process.argv.includes('--zh')
const source=chinese?'README.zh-CN.md':'README.md'
// Local previews can be ahead of the version available for download.
// Check both languages and both filenames against the published label.
const version=readFileSync('README.md','utf8').match(/alt="Preview (\d+\.\d+\.\d+) /)?.[1]
assert.ok(version)
assert.equal(readFileSync('README.zh-CN.md','utf8').match(/alt="(\d+\.\d+\.\d+) 试写版/m)?.[1],version)
const doc=execFileSync('pandoc',['--from=gfm','--to=html5','--wrap=none',source],{encoding:'utf8'})
  .replace(/(src|href|srcset)="(?!#|https?:)/g,'$1="../')
mkdirSync('test-results',{recursive:true})
const out='test-results/'+source.replace('.md','.html')
writeFileSync(out,`<!doctype html>
<html lang="${chinese?'zh-CN':'en'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Rillmark</title>
<style>
:root{color-scheme:light dark;--ink:#1f2328;--link:#0969da;--sub:#59636e;--tint:#f6f8fa;--sep:#d1d9e0;--bg:white}
@media(prefers-color-scheme:dark){:root{--bg:#0d1117;--ink:#f0f6fc;--link:#4493f8;--sub:#9198a1;--tint:#151b23;--sep:#3d444d}}
body{font:16px/1.52 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;max-width:926px;margin:0 auto;padding:32px;color:var(--ink);background:var(--bg);overflow-wrap:break-word}
a{color:var(--link);text-decoration:none}a:hover{text-decoration:underline}
img{max-width:100%;height:auto}
p,ul,ol,table{margin:0 0 16px}h1,h2,h3{font-weight:600;line-height:1.25;margin:24px 0 16px}
h1,h2{border-bottom:1px solid var(--sep);padding-bottom:.3em}h1{font-size:2em;margin-top:0}h2{font-size:1.5em}
ul,ol{padding-left:2em}li+li{margin-top:6px}
blockquote{margin:0 0 16px;border-left:4px solid var(--sep);padding:0 1em;color:var(--sub)}
table{border-collapse:collapse;display:block;width:max-content;max-width:100%;overflow:auto}
th,td{padding:6px 13px;border:1px solid var(--sep)}tbody tr:nth-child(even){background:var(--tint)}
code{padding:.2em .4em;background:var(--tint);border-radius:6px;font:90% ui-monospace,monospace}
@media(max-width:560px){body{padding:20px 16px;font-size:15px}}
</style><body>${doc}</body></html>`)
const browser=await browserType.launch()
try{
  for(const colorScheme of ['light','dark'])for(const width of [1000,768,390,320]){
    for(const reducedMotion of ['reduce','no-preference']){
      const page=await browser.newPage({viewport:{width,height:900},colorScheme,reducedMotion})
      const requests=[]
      page.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())})
      await page.goto(pathToFileURL(out).href)
      const state=await page.evaluate(async()=>{
        const images=Array.from(document.images)
        await Promise.all(images.map(i=>i.decode()))
        const links=Array.from(document.links)
        const top=links.slice(0,2).map(a=>a.getBoundingClientRect().top)
        const jumps=links.filter(a=>a.getAttribute('href').startsWith('#'))
        return {width:document.documentElement.scrollWidth,
          title:document.querySelector('h1')?.innerText,
          jumps:jumps.map(a=>document.getElementById(decodeURIComponent(a.hash.slice(1)))?.tagName),
          visible:images.every(e=>e.complete&&e.naturalWidth&&e.alt&&e.getBoundingClientRect().right<=innerWidth+1),
          images:images.map(e=>e.currentSrc.split('/').at(-1)),
          links:links.filter(a=>a.protocol==='file:'&&!a.hash).map(a=>decodeURIComponent(new URL(a.href).pathname)),
          downloads:links.filter(a=>a.protocol!=='file:').map(a=>a.href),
          nav:Math.max(...top)-Math.min(...top)<3&&top[0]<420}
      })
      const id=colorScheme+(width<=560?'-narrow':'')+(reducedMotion==='reduce'?'-still':'')
      assert.deepEqual(state.images,['stream-'+colorScheme+'.png','mac-preview.png',(chinese?'echo-':'echo-en-')+id+'.webp',
        (chinese?'table-':'table-en-')+colorScheme+(width<=560?'-narrow':'')+'.webp',
        'night-watch-'+colorScheme+(width<=560?'-narrow':'')+'.png',
        'shot-log-'+colorScheme+(width<=560?'-narrow':'')+'.png',
        'drift-'+colorScheme+(width<=560?'-narrow':'')+'.png',
        'buoy-'+colorScheme+(width<=560?'-narrow':'')+'.png',
        'garden-'+colorScheme+(width<=560?'-narrow':'')+'.png',
        'bend-'+colorScheme+(width<=560?'-narrow':'')+'.png',
        'river-'+colorScheme+(width<=560?'-narrow':'')+'.png',
        (width<=560?'detail':'narrow')+(colorScheme==='dark'?'-dark':'')+'.png'])
      assert.equal(state.title,chinese?'Rillmark · 溪墨':'Rillmark')
      assert.deepEqual(state.jumps,Array(5).fill('H2'))
      assert.ok(state.visible)
      assert.deepEqual(requests,[])
      assert.equal(state.width,width)
      assert.ok(state.nav)
      const demos=page.locator('details')
      assert.equal(await demos.count(),1)
      assert.equal(await page.locator('a[href$="Night-watch.md"]').isVisible(),true)
      assert.equal(await page.locator('img[src*="/night-watch-"]').isVisible(),true)
      assert.equal(await demos.locator('img').count(),7)
      for(const img of await demos.locator('img').all())assert.equal(await img.isVisible(),false)
      await demos.locator('summary').click()
      for(const img of await demos.locator('img').all())await img.waitFor()
      assert.equal(await demos.locator('a[href$="River-day.md"]').count(),1)
      assert.equal(await demos.locator('a[href$="Drift.md"]').count(),1)
      assert.equal(await demos.locator('a[href$="Off-course.md"]').count(),1)
      assert.equal(await demos.locator('a[href$="Garden.md"]').count(),1)
      assert.equal(await demos.locator('a[href$="Bend.md"]').count(),1)
      assert.equal(await demos.locator('a[href$="River.md"]').count(),1)
      assert.equal(await demos.locator('a[href$="Logo.md"]').count(),1)
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width)
      await demos.locator('summary').click()
      await page.evaluate(()=>window.scrollTo(0,0))
      for(const link of state.links)assert.ok(existsSync(link),link)
      const repo='https://github.com/XiaoziLee/Rillmark'
      assert.deepEqual(state.downloads,[...['arm64','x86_64'].map(arch=>
        `${repo}/releases/download/v${version}-macos-${arch}/Rillmark-${version}-macOS-${arch}.zip`),repo+'/releases',repo+'/issues'])
      if(width===390&&reducedMotion==='reduce'){
        for(const link of await page.locator('a[href^="#"]').all()){
          const fragment=await link.getAttribute('href')
          await link.click()
          await page.waitForFunction(hash=>decodeURIComponent(location.hash)===decodeURIComponent(hash),fragment)
          assert.ok(await page.evaluate(()=>document.getElementById(decodeURIComponent(location.hash.slice(1))).getBoundingClientRect().top<innerHeight))
        }
        await page.evaluate(()=>window.scrollTo(0,0))
      }
      if(width===1000||width===390)await page.screenshot({path:'test-results/'+source.replace('.md','-')+id+'.png',fullPage:true})
      await page.close()
    }
    console.log(colorScheme,width,'animated and static images, navigation, local links and page width OK')
  }
}finally{await browser.close()}
