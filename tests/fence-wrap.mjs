import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  const long='a'.repeat(229);
  const source='~~~rust\n'+long+'\n\nlet x = "'+'字符'.repeat(39)+'";\nlet y = 2;\n~~~';
  const load=()=>p.evaluate(text=>loadFile({name:'wrap.md',text}),source);
  const choose=async mode=>{
    await q('.fence-settings').click();
    await q('#code-wrap').selectOption(mode);
    await q('#code-options button[type=submit]').click();
    await q('#code-options').waitFor({state:'detached'});
  };
  const scrolls=()=>q('.code>pre,.code>textarea').evaluate(el=>el.scrollWidth>el.clientWidth+1);
  const check=async()=>{
    const differences=await q('.code').evaluate(node=>{
      const rows=node.querySelectorAll('.fence-gutter span');
      return [...node.querySelectorAll('.syntax-keyword')].map((word,i)=>
        Math.abs(word.getBoundingClientRect().top-rows[i+2].getBoundingClientRect().top));
    });
    assert.equal(differences.length,2);
    assert.ok(Math.max(...differences)<8,JSON.stringify(differences));
    assert.equal(await scrolls(),false);
  };
  await load();
  await choose('scroll');
  assert.equal(await q('.fence-gutter').count(),0);
  assert.equal(await scrolls(),true);
  await q('.fence-lines').click();
  await choose('wrap');
  await check();
  await p.setViewportSize({width:420,height:840});
  await check();
  await p.setViewportSize({width:860,height:810});
  await check();
  await q('pre code').click();
  assert.equal(await scrolls(),false);
  assert.equal(await q('.fence-gutter span').count(),5);
  assert.equal(await f.inputValue(),source);
  await q('.fence-lines').click();
  assert.equal(await q('.fence-gutter').count(),0);
  assert.equal(await scrolls(),false);
  await choose('scroll');
  assert.equal(await scrolls(),true);
  assert.deepEqual(await p.evaluate(()=>[dirty,serialized()]),[false,source]);
  await p.reload();await q('body[data-ready]').waitFor();
  await load();
  assert.equal(await scrolls(),true);
  await p.evaluate(()=>window.print=()=>{});
  await q('#export').click();
  await q('#print').click();
  await p.emulateMedia({media:'print'});
  await q('#print-document pre code').waitFor();
  assert.equal(await q('#print-document pre').evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
  assert.equal(await q('#print-document pre code').textContent(),source.slice(8,-3));
  assert.equal(await q('#print-document .fence-tools,#print-document .fence-gutter').count(),0);
},{width:340,height:820});
console.log('Wrap and scroll without coupling line numbers, responsive gutters and printed long lines OK');
