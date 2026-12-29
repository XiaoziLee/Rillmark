import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source=[
  '~~~mermaid','classDiagram',
  'class Shape {','<<interface>>','+String color','+area() double*','}',
  'Shape <|-- Circle','Shape <|-- Square',
  'Circle : -double radius','Circle : +area() double',
  'Square : -double side','Square : +area() double',
  'Circle "1" *-- "1" Center : 圆心','Center : +double x','Center : +double y','~~~'
].join('\n');
await test(async(p,k,f,q)=>{
  const requests=[];
  p.on('request',request=>{if(/^https?:/i.test(request.url()))requests.push(request.url())});
  await p.evaluate(text=>loadFile({name:'class.md',text}),source);
  const svg=q('.diagram-class');
  assert.deepEqual(await svg.locator('.class-title').allTextContents(),['Shape','Circle','Square','Center']);
  assert.equal(await svg.locator('.class-field').count(),5);
  assert.equal(await svg.locator('.class-method').count(),3);
  assert.deepEqual(await svg.locator('.class-count').allTextContents(),['1','1']);
  assert.equal(await svg.locator('.class-composition').count(),1);
  assert.equal(await svg.locator('.class-inheritance').count(),2);
  const result=await svg.evaluate(svg=>{
    const nodes=[...svg.querySelectorAll('.class-node')];
    const parent=nodes[0].getBoundingClientRect();
    const tips=[...svg.querySelectorAll('.class-inheritance')].map(t=>t.getBoundingClientRect());
    const arrows=tips.every(r=>Math.abs(r.top-parent.bottom)<2&&r.left>parent.left&&r.right<parent.right);
    const members=nodes.every(n=>{
      const box=n.getBoundingClientRect();
      return [...n.querySelectorAll('text')].every(t=>{
        const r=t.getBoundingClientRect();
        return r.left>box.left&&r.right<box.right&&r.top>box.top&&r.bottom<box.bottom;
      });
    });
    const boxes=[...svg.querySelectorAll('.class-node,.class-count,.diagram-caption')].map(n=>n.getBoundingClientRect());
    const overlap=boxes.some((a,i)=>boxes.slice(i+1).some(b=>
      a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top));
    return {arrows,members,overlap};
  });
  assert.deepEqual(result,{arrows:true,members:true,overlap:false});
  if(process.env.RILLMARK_DIAGRAM_SHOTS)await svg.screenshot({path:'test-results/class.png'});
  await svg.locator('.class-title text').first().click();
  assert.equal(await f.inputValue(),source);
  await f.fill(source.replace('Shape <|-- Circle','Shape <|--'));
  assert.match(await q('.diagram-error').textContent(),/类名/);
  const fixed=source.replace('double side','double length');
  await f.fill(fixed);
  assert.match(await svg.textContent(),/double length/);
  await k.press('Escape');
  assert.equal(await p.evaluate(()=>serialized()),fixed);
  const file=p.waitForEvent('download');
  await q('.diagram-export').selectOption('svg');
  const xml=await readFile(await (await file).path(),'utf8');
  assert.match(xml,/class-inheritance/);
  assert.doesNotMatch(xml,/<script|<foreignObject|href=/);
  assert.deepEqual(requests,[]);
});
console.log('UML class members, parent-directed triangles, multiplicities, editing and SVG export OK');
