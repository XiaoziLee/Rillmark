// Optional integration check: invoke the installed Pandoc in the native
// sandbox and open its actual single-file output without a network.
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const {tmpdir}=require('node:os');
const {spawnSync}=require('node:child_process');
const {pathToFileURL}=require('node:url');
const engine=process.argv[2]||'chromium';
assert.ok(['chromium','webkit','firefox'].includes(engine));
if(engine!=='chromium'&&!process.env.PLAYWRIGHT_BROWSERS_PATH&&fs.existsSync('target/browsers'))
  process.env.PLAYWRIGHT_BROWSERS_PATH=resolve('target/browsers');
const { [engine]:browserType }=require('playwright');

async function verify(file){
  const produced=spawnSync('cargo',['+1.99.1','test','--manifest-path','native/Cargo.toml',
    '--lib','--locked','--offline','--quiet','--','--ignored','--exact',
    'convert::output::tests::real_reveal_presentation'],{
      stdio:'inherit',env:{...process.env,CARGO_BUILD_JOBS:'2',RILLMARK_TEST_REVEAL_OUTPUT:file}
    });
  assert.equal(produced.status,0);
  const html=fs.readFileSync(file,'utf8');
  const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
  assert.equal(scripts.length,2);
  for(const [i,name] of ['reveal.js','player.js'].entries()){
    assert.equal(scripts[i],fs.readFileSync('native/src/convert/reveal/'+name,'utf8'));
    const digest=createHash('sha256').update(scripts[i]).digest('base64');
    assert.ok(html.includes("'sha256-"+digest+"'"));
  }
  assert.ok(html.includes(fs.readFileSync('native/src/convert/reveal/LICENSE','utf8')));
  const browser=await browserType.launch();
  try{
    const page=await browser.newPage({offline:true,viewport:{width:1024,height:640}});
    const url=pathToFileURL(file).href;
    const errors=[],requests=[];
    page.on('pageerror',err=>errors.push(err.message));
    page.on('request',r=>{if(r.url()!==url)requests.push(r.url())});
    await page.addInitScript(()=>{
      window.violations=[];
      addEventListener('securitypolicyviolation',e=>violations.push(e.effectiveDirective));
    });
    await page.goto(url);
    await page.waitForFunction(()=>window.Reveal?.isReady(),null,{timeout:5000});
    assert.equal(await page.evaluate(()=>Reveal.getTotalSlides()),3);
    const current=()=>page.evaluate(()=>Reveal.getCurrentSlide().innerText);
    assert.match(await current(),/第一张[\s\S]*重点[\s\S]*目的地[\s\S]*插图说明/);
    assert.equal(await page.locator('.slides :is(a,img,script,iframe,style,object,[src],[href])').count(),0);
    const slide=async i=>page.waitForFunction(n=>Reveal.getIndices().h===n,i,{timeout:3000});
    await page.keyboard.press('Space');await slide(1);
    assert.match(await current(),/第二张[\s\S]*长度[\s\S]*完成/);
    await page.locator('.navigate-right').first().click();await slide(2);
    assert.match(await current(),/<script>must_stay_text\(\)<\/script>/);
    await page.setViewportSize({width:360,height:540});
    await page.waitForFunction(()=>Reveal.getConfig().width===700,null,{timeout:3000});
    assert.equal(await page.evaluate(()=>Reveal.getIndices().h),2);
    assert.ok(await page.evaluate(()=> {
      const box=Reveal.getCurrentSlide().getBoundingClientRect();
      return box.x>=-1&&box.right<=innerWidth+1&&box.y>=-1&&box.bottom<=innerHeight+1;
    }));
    await page.keyboard.press('ArrowLeft');await slide(1);
    assert.equal(await page.evaluate(()=>window.documentScriptRan),undefined);
    assert.deepEqual(await page.evaluate(()=>window.violations),[]);
    assert.deepEqual(requests,[]);
    assert.deepEqual(errors,[]);
    console.log(engine,'offline presentation passed');
  }finally{await browser.close()}
}
const dir=fs.mkdtempSync(join(tmpdir(),'rillmark-reveal-'));
const file=join(dir,'slides.html');
verify(file).catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{
  if(fs.existsSync(file))fs.unlinkSync(file);
  fs.rmdirSync(dir);
});
