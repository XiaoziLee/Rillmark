import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const fence=body=>'~~~mermaid\n'+body+'\n~~~';
const graph=[
  'flowchart TD',
  'A([开始]) --> B{是否通过？}',
  'B -- 是 --> C[发布结果]',
  'B -- 否 --> D[调整参数]',
  'D -.-> B',
  'C ==> E([完成])'
].join('\n');
const branch='graph LR; A[Input] --> B(Choose); B --> C{Ready?}; C -->|Yes| D[Save]; C -->|No| E[Edit]';
const source=[graph,branch].map(fence).join('\n\n');

await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'流程.md',text}),source);
  const svg=q('.diagram-flow').first();
  assert.equal(await q('.diagram-flow').count(),2);
  assert.equal(await svg.locator('.diagram-node').count(),5);
  assert.equal(await svg.locator('.diagram-edge').count(),5);
  assert.equal(await svg.locator('.diagram-caption').count(),2);
  assert.deepEqual(await svg.locator('.diagram-caption text').allTextContents(),['是','否']);
  assert.equal(await q('pre:visible').count(),0);
  const geometry=await p.evaluate(()=>{
    const results=[];
    for(const svg of document.querySelectorAll('.diagram-flow')){
      const bounds=svg.viewBox.baseVal;
      const nodes=[...svg.querySelectorAll('.diagram-node,.diagram-caption')];
      const boxes=nodes.map(node=>node.getBBox());
      for(const [i,b] of boxes.entries()){
        if(b.x<0||b.y<0||b.x+b.width>bounds.width||b.y+b.height>bounds.height)results.push('outside');
        for(const other of boxes.slice(i+1)){
          if(b.x<other.x+other.width&&b.x+b.width>other.x&&b.y<other.y+other.height&&b.y+b.height>other.y)results.push('overlap');
        }
        const shape=nodes[i].firstElementChild.getBBox();
        for(const text of nodes[i].querySelectorAll('text')){
          const t=text.getBBox();
          if(t.x<shape.x||t.x+t.width>shape.x+shape.width||t.y<shape.y-1||t.y+t.height>shape.y+shape.height+1)results.push('clipped text '+text.textContent);
        }
      }
      for(const path of svg.querySelectorAll('.diagram-edge')){
        if(path.getTotalLength()<15)results.push('empty edge');
      }
    }
    return results;
  });
  assert.deepEqual(geometry,[]);
  await p.emulateMedia({colorScheme:'dark'});
  await p.waitForFunction(()=>document.documentElement.dataset.palette==='dark');
  assert.notEqual(await svg.locator('text').first().evaluate(el=>getComputedStyle(el).fill),'rgb(36, 61, 64)');
  await q('.diagram-toggle').first().click();
  assert.equal(await q('.diagram-view').count(),0);
  assert.equal(await q('pre:visible').count(),2);
  assert.ok(await p.evaluate(s=>serialized()===s&&!dirty,source));
  await q('.diagram-toggle').first().click();
  await svg.locator('.diagram-node').first().click();
  assert.equal(await f.inputValue(),fence(graph));
  await f.fill(fence('graph LR; X -->'));
  assert.match(await q('.diagram-error').textContent(),/图表预览/);
  await f.fill(fence('graph LR; X --> Y[完成]'));
  assert.equal(await q('.editing .diagram-node').count(),2);
  await k.press('Escape');
  const pending=p.waitForEvent('download');
  await q('#export').click();
  await q('#export-html').click();
  const html=await readFile(await (await pending).path(),'utf8');
  assert.equal((html.match(/class="diagram-flow"/g)||[]).length,2);
  assert.doesNotMatch(html,/<button|<script|<foreignObject|<iframe|<embed/i);
  await k.press('Control+/');
  assert.equal(await f.inputValue(),fence('graph LR; X --> Y[完成]')+'\n\n'+fence(branch));
});
await test(async(p,k,f,q)=>{
  const urls=[];
  p.on('request',e=>urls.push(e.url()));
  const source=[fence('graph TD; A["<script>window.bad=1</script>"] --> B["</text><image href=\'https://example.test\' onload=\'bad()\'>"]'),
    fence('graph LR; click A "https://example.test"'),fence(branch)].join('\n\n');
  await p.evaluate(text=>loadFile({name:'unsafe.md',text}),source);
  assert.equal(await q('.diagram-view svg').count(),2);
  assert.equal(await q('.diagram-error').count(),1);
  assert.equal(await q('.diagram-view svg :is(image,script,iframe,a,use,foreignObject,style,[onload],[href],[src])').count(),0);
  assert.ok(await p.evaluate(s=>!window.bad&&serialized()===s&&document.documentElement.scrollWidth<=innerWidth,source));
  assert.deepEqual(urls,[]);
  assert.ok(await q('.diagram-view').last().evaluate(el=>el.scrollWidth>el.clientWidth));
},{width:340,height:620});
await test(async(p,k,f,q)=>{
  const source='~~~flow\na=>start: 开始\nb=>condition: 是否继续\ne=>end: 完成\na->b\nb(yes)->a\nb(no)->e\n~~~';
  await p.evaluate(text=>loadFile({name:'flow.md',text}),source);
  assert.equal(await q('.diagram-view svg .diagram-node').count(),3);
  await q('.diagram-toggle').click();
  await p.reload();
  await q('body[data-ready]').waitFor();
  await p.evaluate(text=>loadFile({name:'flow.md',text}),source);
  assert.equal(await q('.diagram-view svg').count(),0);
  assert.equal(await q('.diagram-toggle').getAttribute('aria-pressed'),'false');
  assert.ok(await p.evaluate(s=>serialized()===s&&!dirty,source));
});
console.log('Safe offline flowcharts, bounded labels, editing, disabled view, mobile and HTML export OK');
