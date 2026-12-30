// Pass the output of site/build.mjs, or the deployed HTTPS base URL.
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, lstatSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {browserType} from '../browser.mjs';
import {downloads, homepage, version} from '../../site/release.mjs';

const input = process.argv[2];
const live = input === homepage;
// WebKit's automated screenshot hook tries to inject inline CSS. Run
// the same interaction suite there without weakening the site's CSP.
const screens = browserType.name() === 'webkit' ? undefined : process.argv[3];
const entries = ['.nojekyll', 'examples.js', 'icon.png', 'index.html', 'mark.svg', 'page.css', 'river.webp', 'zh.html'];
let server, url = homepage;
if (!live) {
  const root = resolve(input);
  assert.deepEqual(readdirSync(root).sort(), entries);
  const types = {css:'text/css', js:'text/javascript', svg:'image/svg+xml', webp:'image/webp', png:'image/png', html:'text/html'};
  const site = new Map();
  for (const path of entries) {
    assert(lstatSync(join(root,path)).isFile());
    const bytes = readFileSync(join(root,path));
    if (!/png|webp/.test(path)) {
      assert(!/\/Users\/|localhost|file:\/\/|@[\w.]+\.[a-z]{2,}|https?:\/\/(?!github.com\/XiaoziLee\/Rillmark|xiaozilee.github.io\/Rillmark|www.w3.org\/)/i.test(bytes.toString()), path);
    }
    site.set('/Rillmark/'+path, [types[path.split('.').pop()],bytes]);
  }
  assert.deepEqual(site.get('/Rillmark/icon.png')[1],readFileSync('assets/Rillmark-64.png'));
  assert.deepEqual(site.get('/Rillmark/mark.svg')[1],readFileSync('mac/mark.svg'));
  for (const {file,hash,bytes} of downloads) {
    const data=readFileSync(join('preview',version+'-mac',file));
    assert.equal(data.length,bytes);
    assert.equal(createHash('sha256').update(data).digest('hex'), hash);
  }
  site.set('/Rillmark/',site.get('/Rillmark/index.html'));
  server=createServer((req,res)=>{
    const resource=site.get(req.url);
    if(!resource) return res.writeHead(404).end();
    res.writeHead(200,{'Content-Type':resource[0]}).end(resource[1]);
  });
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  url=`http://127.0.0.1:${server.address().port}/Rillmark/`;
}

let browser;
try {
  browser=await browserType.launch();
  const page=await browser.newPage({viewport:{width:1440,height:960},reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text().slice(0,180))});
  page.on('request',req=>{if(!req.url().startsWith(url))errors.push('third-party request')});
  page.setDefaultTimeout(live?30000:4800);
  await page.goto(url);
  const widths=[1440,390,320,375,430,560,640,768,1024,1280,1920];
  for(const lang of ['en','zh-CN']){
    assert.equal(await page.locator('html').getAttribute('lang'),lang);
    assert.equal(await page.locator('#name').textContent(),'Rillmark');
    assert(await page.evaluate(()=>[...document.images].every(img=>img.naturalWidth>0)));
    const links=await page.locator('a[download]').evaluateAll(ls=>ls.map(a=>[a.href,a.download]));
    assert.equal(links.length,4);
    links.forEach(([href,file],i)=>{
      const {arch,url:target}=downloads[i%2];
      assert.equal(href,target);
      assert.equal(file,`Rillmark-${version}-macOS-${arch}.dmg`);
      assert(target.endsWith(`/v${version}-macos-${arch}/${file}`));
    });
    for (const width of widths) {
      const height=width===1440?960:844;
      await page.setViewportSize({width,height});
      const layout=await page.evaluate(()=>({
        overflow:document.documentElement.scrollWidth>innerWidth,
        aspect:(img=> Math.abs(img.width/img.height-img.naturalWidth/img.naturalHeight)<.023)(document.querySelector('.scene img')),
        meta:document.querySelector('.meta').getBoundingClientRect().height<25,
        visible:[...document.querySelectorAll('.download')].every(a=>{
          const r=a.getBoundingClientRect();
          return r.top>0 && r.bottom<=innerHeight && r.height>=44 &&
            document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('a')===a;
        })
      }));
      assert.deepEqual(layout,{overflow:false,aspect:true,meta:true,visible:true},lang+' '+width);
      if (screens && [1440,390,768,320].includes(width))
        await page.screenshot({caret:'initial',path:join(screens,lang+width+'.png'),fullPage:width===1440});
    }
    for(const width of [1440,320]){
      await page.setViewportSize({width,height:900});
      const nav=page.locator('.switcher button');
      const toggle=page.locator('#toggle');
      for (const [i,target,source] of [[0,'blockquote','### '],[1,'mfrac','\\frac'],[2,'table tbody tr','|']]){
        await nav.nth(i).click();
        const sample=page.locator('#note-'+i);
        assert(await sample.locator(target).first().isVisible());
        assert.equal(await page.locator('#file').textContent(),await sample.getAttribute('data-file'));
        assert.equal(await nav.nth(i).getAttribute('aria-pressed'),'true');
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        if (screens && width===1440 && lang==='en' && i===1)
          await page.locator('.window').screenshot({caret:'initial',path:join(screens,'formula.png')});
        await toggle.press('Enter');
        assert((await sample.locator('pre:visible').textContent()).includes(source));
        await toggle.press('Space');
        assert.equal(await toggle.getAttribute('aria-pressed'),'false');
      }
    }
    await page.locator('.chip-help').click();
    assert(page.url().endsWith('#install'));
    await page.locator('summary').click();
    assert.deepEqual(await page.locator('.digest code').allTextContents(),downloads.map(d=>d.hash));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.locator('.language').click();
    await page.waitForLoadState('load');
  }
  assert.equal(page.url().replace(/\/index\.html$/, '/'),url);
  assert.equal(await page.locator('html').getAttribute('lang'),'en');
  assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'),homepage);
  assert.deepEqual(errors,[]);
  const plain=await browser.newPage({javaScriptEnabled:false});
  await plain.goto(url);
  assert.equal(await plain.locator('.download:visible').count(),2);
  assert.equal(await plain.locator('button:visible').count(),0);
  assert(await plain.locator('blockquote').first().isVisible());
  if (!live) {
    // Double-clicking a local directory link can open a file listing.
    // Verify both language links without a server, network or script.
    const copy=await browser.newPage({offline:true,javaScriptEnabled:false});
    const file=name=>pathToFileURL(resolve(input,name)).href;
    await copy.goto(file('zh.html'));
    for (const [name,lang] of [['index.html','en'],['zh.html','zh-CN']]) {
      await copy.locator('.language').click();
      await copy.waitForLoadState('load');
      assert.equal(copy.url(),file(name));
      assert.equal(await copy.locator('html').getAttribute('lang'),lang);
      assert.deepEqual(await copy.locator('.download').evaluateAll(as=>as.map(a=>a.href)),downloads.map(d=>d.url));
    }
  }
  console.log(browserType.name(),live?'live':'local','both languages, 11 viewport widths, samples, keyboard, downloads and no-JS fallback passed');
} finally {
  await browser?.close();
  server?.close();
}
