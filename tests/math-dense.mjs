import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const initial=await p.evaluate(()=>{
    state.inline=true;
    equationTags='all';
    const text='$$\\newcommand{\\sq}[1]{#1^2}$$\n\n'+'$$a=b$$\n\n'.repeat(3000)+'$$\\sq{x}$$';
    loadFile({name:'dense-math.md',text});
    return {dense:state.dense,large:state.large,rendered:mathWindow.groups.size,indexed:mathWindow.local.rows.length};
  });
  assert.equal(initial.dense,true);
  assert.equal(initial.large,false);
  assert.ok(initial.rendered<=8);
  assert.equal(initial.indexed,0);
  await k.press('Control+End');
  await q('.equation-preview msup').waitFor();
  assert.match(await q('.equation-preview').textContent(),/\(3002\)/);
  assert.equal(await f.inputValue(),'$$\\sq{x}$$');
  await f.fill('$$\\sq{y}$$');
  assert.match(await q('.equation-preview').textContent(),/\(3002\)/);
  assert.equal(await q('.equation-preview msup').count(),1);
  assert.ok(await q('.block').count()<200);
});
await test(async(p,k,f,q)=>{
  await p.evaluate(()=>{
    state.inline=true;
    equationTags='all';
    const text='See $\\eqref{last}$\n\n'+'$$a=b$$\n\n'.repeat(2900)+'$$c\\label{last}$$';
    loadFile({name:'dense-ref.md',text});
  });
  await p.waitForFunction(()=>document.querySelector('[data-equation]')?.textContent==='(2901)');
  assert.ok(await p.evaluate(()=>!dirty));
  await p.evaluate(()=>{
    loadFile({name:'dense-switch.md',text:'$\\eqref{missing}$\n\n'+'$$a=b$$\n\n'.repeat(3021)});
    loadFile({name:'clean.md',text:'$$x$$'});
  });
  await p.waitForFunction(()=>!mathWindow);
  assert.equal(await q('math').count(),1);
  assert.match(await q('math').textContent(),/\(1\)/);
});
await test(async(p,k,f,q)=>{
  await p.evaluate(()=>{
    equationTags='all';
    const text='$$\\newcommand{\\sq}[1]{#1^2}$$\n\n'+'plain '.repeat(12000)+'\n\n$$\\sq{y}$$';
    loadFile({name:'long-normal.md',text});
    draw(text.lastIndexOf('\\sq'));
  });
  assert.ok(await p.evaluate(()=>!state.large&&!state.dense));
  assert.match(await q('.equation-preview').textContent(),/\(2\)/);
  await f.fill('$$\\sq{z}$$');
  assert.equal(await q('.equation-preview msup').count(),1);
});
console.log('3,002 equations open lazily, update references and keep numbering while editing');
