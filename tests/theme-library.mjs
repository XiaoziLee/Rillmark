import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const body='# 标题\n\n正文\n\n~~~rs\nfn main() {}\n~~~';
const load=p=>p.evaluate(text=>loadFile({name:'书页.md',text}),body);
const styles={
  '晨光.css':'#write h1 {color:#113355;font-weight:700;} #write p {font-family:Georgia,serif;line-height:2;}',
  'base.user.css':'h1{color:#703905;}',
  '晨光.user.css':'h1{color:#660055;}'
};
const file=([name,text])=>({name,buffer:Buffer.from(text),mimeType:'text/css'});
const open=async q=>{await q('#view').click();await q('#local-themes').click();};
const color=q=>q('#paper h1').evaluate(el=>getComputedStyle(el).color);
await test(async(p,k,f,q)=>{
  await p.emulateMedia({colorScheme:'light'});
  await load(p);
  const initial=await color(q);
  const header=async()=>q('header').evaluate(el=>{
    const style=getComputedStyle(el);return [style.color,style.fontFamily,style.height];
  });
  const controls=await header();
  await open(q);
  const choose=q('#local-input');
  await choose.setInputFiles(Object.entries(styles).reverse().map(file));
  await q('#local-list label').nth(2).waitFor();
  assert.equal(await color(q),'rgb(102, 0, 85)');
  assert.deepEqual(await header(),controls);
  assert.ok(await q('#paper p').evaluate(el=>getComputedStyle(el).fontFamily.includes('Georgia')));
  assert.match(await q('#local-summary').textContent(),/晨光\.css.*base\.user.*晨光\.user/);
  const checkbox=name=>q('#local-list label').filter({hasText:name}).locator('input');
  await checkbox('晨光.user.css').uncheck();
  assert.equal(await color(q),'rgb(112, 57, 5)');
  await checkbox('base.user.css').uncheck();
  assert.equal(await color(q),'rgb(17, 51, 85)');
  await q('#local-enabled').uncheck();
  assert.equal(await color(q),initial);
  await q('#local-enabled').check();
  await q('#local-close').click();
  await p.reload();
  await q('body[data-ready]').waitFor();
  await load(p);
  assert.equal(await color(q),'rgb(17, 51, 85)');
  await p.evaluate(()=>dispatchEvent(new Event('beforeprint')));
  await p.emulateMedia({media:'print'});
  assert.notEqual(await q('#print-document h1').evaluate(el=>getComputedStyle(el).color),'rgb(17, 51, 85)');
  await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
  await p.emulateMedia({media:'screen'});
  const pending=p.waitForEvent('download');
  await q('#export').click();
  await q('#export-html').click();
  const html=await readFile(await (await pending).path(),'utf8');
  assert.doesNotMatch(html,/晨光|local-document-style|#113355/);
  await p.emulateMedia({colorScheme:'dark'});
  await p.waitForFunction(()=>document.documentElement.dataset.palette==='dark');
  assert.equal(await q('#local-document-style').textContent(),'');
  await p.emulateMedia({colorScheme:'light'});
  await p.waitForFunction(()=>document.documentElement.dataset.palette==='light');
  await q('#paper p').click();
  assert.ok(await f.evaluate(el=>!getComputedStyle(el).fontFamily.includes('Georgia')));
  await f.fill('改写');
  await f.evaluate(el=>{window.originalField=el;el.setSelectionRange(0,2);});
  await open(q);
  await q('#local-list button[aria-label="移除 晨光.css"]').click();
  await q('#local-close').click();
  assert.equal(await color(q),initial);
  assert.ok(await f.evaluate(el=>el===window.originalField&&document.activeElement===el&&el.selectionEnd===2));
  assert.ok(await p.evaluate(()=>dirty&&state.text.includes('改写')));
  await k.press('Control+z');
  assert.ok(await p.evaluate(text=>serialized()===text&&!dirty,body));
});

await test(async(p,k,f,q)=>{
  const network=[];
  p.on('request',r=>{if (/^https?:/.test(r.url())) network.push(r.url());});
  await load(p);
  await q('#view').click();
  assert.ok(await q('#view-panel').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await q('#local-themes').click();
  const input=q('#local-input');
  await input.setInputFiles(file(['晨光.css',styles['晨光.css']]));
  await q('#local-list label').waitFor();
  for(const invalid of ['#write {background:url(https://example.invalid/image)}',
    'p{background:url(file:///private/picture)}','header{display:none}',
    'p{background:#eee;pointer-events:none}','#paper{position:fixed;z-index:9000}']) {
    await input.setInputFiles([file(['晨光.css','p{color:#e00}']),file(['危险.css',invalid])]);
    await p.waitForFunction(()=>document.querySelector('#theme-library [role=status]').textContent.includes('未更改'));
    assert.equal(await color(q),'rgb(17, 51, 85)');
    assert.equal(await q('#local-list label').count(),1);
  }
  assert.ok(await q('#theme-library').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await k.press('Escape');
  await p.evaluate(()=>localStorage.setItem('rillmark.localThemes',JSON.stringify({
    files:[{name:'base.user.css',text:'header {display:none}'}]
  })));
  await p.reload();
  await q('body[data-ready]').waitFor();
  assert.equal(await q('#local-document-style').textContent(),'');
  assert.ok(await q('#view').isEnabled());
  assert.deepEqual(network,[]);
},{width:320,height:390});
