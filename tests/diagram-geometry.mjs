import {test} from './browser.mjs';
import assert from 'node:assert/strict';
const charts=[
  'flowchart LR\nA --> B\nA --> C\nC --> A',
  'sequenceDiagram\n甲->>乙: 材料\n乙-->>甲: 结果',
  'gantt\ndateFormat YYYY-MM-DD\nsection 编排\n核对资料 :a, 2026-01-02, 2d\n交付 :after a, 2d'
];
const source=charts.map(c=>'~~~mermaid\n'+c+'\n~~~').join('\n\n');
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'图表.md',text}),source);
  const panel=q('#diagram-options');
  async function set(options){
    await q('.diagram-options').first().click();
    for(const [key,value] of Object.entries(options))await panel.locator('[name='+key+']').selectOption(value);
    await panel.locator('[type=submit]').click();
  }
  const flow=q('.diagram-flow'),seq=q('.diagram-sequence'),gantt=q('.diagram-gantt');
  const arrowheads=()=>flow.locator('.diagram-arrow').evaluateAll(nodes=>nodes.map(n=>n.outerHTML));
  const tick=async()=>Number(await gantt.locator('.gantt-tick').first().getAttribute('x'));
  assert.equal(await tick(),246);
  assert.doesNotMatch(await seq.textContent(),/\d · /);
  const tips=await arrowheads();
  const curves=[];
  for(const curve of ['step','natural','linear','basis']){
    await set({curve});
    assert.deepEqual(await arrowheads(),tips);
    curves.push(await flow.locator('.diagram-edge').first().getAttribute('d'));
  }
  assert.equal(new Set(curves).size,4);
  assert.equal(curves[3].match(/ C/g).length,3);
  await set({sequenceNumbers:'true',ganttLeftPadding:'75'});
  assert.match(await seq.textContent(),/1 · 材料2 · 结果/);
  assert.equal(await tick(),75);
  const bar=()=>gantt.locator('.gantt-bar').first().getAttribute('width');
  const width=await bar();
  for(const padding of [75,150,200,300,400]){
    await set({ganttLeftPadding:String(padding)});
    assert.equal(await tick(),padding);
    assert.equal(await bar(),width);
    const problems=await gantt.evaluate(svg=>{
      const labels=Array.from(svg.querySelectorAll('text'),el=>el.getBoundingClientRect());
      const bounds=svg.getBoundingClientRect();
      return labels.some((r,i)=>r.x<bounds.x-1||r.right>bounds.right+1||r.y<bounds.y-1||r.bottom>bounds.bottom+1||
        labels.slice(i+1).some(s=>Math.min(r.right,s.right)-Math.max(r.x,s.x)>1&&Math.min(r.bottom,s.bottom)-Math.max(r.y,s.y)>1));
    });
    assert.equal(problems,false);
  }
  assert.deepEqual(await p.evaluate(()=>[state.text,dirty]),[source,false]);
});
console.log('Diagram routing options preserve edge endpoints, numbering and Gantt labels fit at every left padding OK');
