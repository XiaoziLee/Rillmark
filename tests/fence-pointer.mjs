import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  const load=text=>p.evaluate(text=>loadFile({name:'point.md',text}),text);
  const caret=()=>f.evaluate(el=>el.selectionStart);
  const source='  ~~~~rust attr\n  let a = "🪐alpha";\n\n  let b = "🪐alpha";\n ~~~~~';
  await load('前言\n\n'+source);
  await q('.fence-lines').click();
  const point=await q('.syntax-string').nth(1).evaluate(el=>{
    const range=document.createRange();
    range.setStart(el.firstChild,3);
    range.setEnd(el.firstChild,4);
    const box=range.getBoundingClientRect();
    return {x:box.left+1,y:box.top+box.height/2};
  });
  await p.mouse.click(point.x,point.y);
  const at=source.lastIndexOf('alpha');
  assert.equal(await caret(),at);
  await k.insertText('X');
  assert.equal(await f.inputValue(),source.slice(0,at)+'X'+source.slice(at));
  await k.press('Control+z');
  assert.equal(await p.evaluate(()=>serialized()),'前言\n\n'+source);

  const compact='~~~rust\n~~~';
  await load(compact);
  await q('.code pre').click();
  assert.equal(await caret(),compact.lastIndexOf('~~~'));
  assert.equal(await f.inputValue(),compact);
  assert.equal(await p.evaluate(()=>dirty),false);
  await k.insertText('let x = 1;');
  assert.equal(await f.inputValue(),'~~~rust\nlet x = 1;\n~~~');
  assert.equal(await caret(),'~~~rust\nlet x = 1;'.length);
  await k.press('Control+z');
  assert.equal(await p.evaluate(()=>serialized()),compact);

  const diagram='~~~mermaid\nflowchart LR\nA-->B\n~~~';
  await load(diagram);
  await q('.diagram-node').first().click();
  assert.equal(await caret(),diagram.indexOf('\n~~~'));
  await k.insertText('-->C');
  assert.equal(await f.inputValue(),diagram.replace('A-->B','A-->B-->C'));
});
console.log('Fence clicks retain source locations, compact delimiters and generated diagrams OK');
