import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const graph='graph TD; A[颜色 #243d40] --> B[保存]';
const source='~~~mermaid\n'+graph+'\n~~~';
await test(async(p,k,f,q)=>{
  const open=()=>p.evaluate(text=>loadFile({name:'图.md',text}),source);
  await open();
  const svg=q('.diagram-view svg'),settings=q('#diagram-options');
  const set=async options=>{
    await q('.diagram-options').click();
    for(const [key,value] of Object.entries(options))await settings.locator('[name='+key+']').selectOption(value);
    await settings.locator('[type=submit]').click();
  };
  const margin=()=>svg.evaluate(el=>{
    const box=el.getBoundingClientRect(),parent=el.parentElement.getBoundingClientRect();
    return [Math.round(box.left-parent.left),Math.round(parent.right-box.right)];
  });
  let sides=await margin();assert.ok(sides[0]>0&&Math.abs(sides[1]-sides[0])<=1);
  await set({theme:'night',align:'left',font:'serif'});
  assert.equal((await margin())[0],0);
  assert.equal(await svg.getAttribute('data-theme'),'night');
  assert.equal(await svg.locator('.diagram-paper').getAttribute('fill'),'#121829');
  assert.equal(await svg.locator('text').first().evaluate(el=>getComputedStyle(el).fill),'rgb(229, 233, 250)');
  assert.match(await svg.getAttribute('font-family'),/serif/);
  await p.emulateMedia({colorScheme:'dark'});
  await p.waitForFunction(()=>document.documentElement.dataset.palette==='dark');
  await set({theme:'forest',align:'right',font:'mono'});
  assert.equal((await margin())[1],0);
  assert.equal(await svg.locator('text').first().evaluate(el=>getComputedStyle(el).fill),'rgb(23, 59, 46)');
  assert.match(await svg.textContent(),/颜色 #243d40/);
  assert.match(await svg.getAttribute('font-family'),/monospace/);
  const saved=p.waitForEvent('download');
  await q('#export').click();await q('#export-html').click();
  const html=await readFile(await (await saved).path(),'utf8');
  const exported=await p.evaluate(html=>{
    const svg=new DOMParser().parseFromString(html,'text/html').querySelector('.diagram-flow');
    return [svg.dataset.theme,svg.style.marginRight,svg.style.marginLeft];
  },html);
  assert.deepEqual(exported,['forest','0px','auto']);
  assert.deepEqual(await p.evaluate(()=>[state.text,dirty]),[source,false]);
  await p.reload();await p.waitForSelector('body[data-ready]');await open();
  assert.equal(await svg.getAttribute('data-theme'),'forest');
  assert.equal((await margin())[1],0);
});

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.sent=[];
    window.ipc={postMessage:raw=>{const msg=JSON.parse(raw);if(msg.op==='exportDiagram')sent.push(msg)}};
    localStorage.setItem('rillmark.diagram-style',JSON.stringify({align:'left',theme:'forest',font:'url(file://x)',themeCSS:'x'}));
  });
  await p.reload();await p.waitForSelector('body[data-ready]');
  await p.evaluate(text=>rillNative({type:'opened',documentId:42,name:'测试.md',text}),source);
  await q('.diagram-export').selectOption('svg');
  assert.deepEqual(await p.evaluate(()=>sent[0]),{op:'exportDiagram',format:'svg',language:'mermaid',
    source:graph+'\n',documentId:42,diagramStyle:{theme:'forest',align:'left'}});
});
console.log('Diagram palette and alignment, local preferences, dark reading mode, HTML and trusted native SVG parameters OK');
