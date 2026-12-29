import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {readFile} from 'node:fs/promises';
const text='甲   乙\n丙  \n丁<br/>另起\n\n~~~js\nx  y\n~~~';
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'排版.md',text}),text);
  const toggle=async ids=>{
    await q('#view').click();
    for(const id of ids)await q('#syntax-'+id).click();
    await k.press('Escape');
  };
  const count=()=>q('#paper p br').count();
  const saved=async format=>{
    const pending=p.waitForEvent('download');
    await q('#export').click();await q('#export-'+format).click();
    return readFile(await (await pending).path(),'utf8');
  };
  assert.equal(await count(),3);
  await toggle(['foldBreaks','preserveSpaces']);
  assert.equal(await count(),2);
  assert.equal(await q('#paper .literal-spacing').textContent(),'甲   乙');
  assert.equal(await q('#paper pre .literal-spacing').count(),0);
  assert.equal(await p.evaluate(()=>{
    const b=blocks[0],node=b.node.querySelector('.literal-spacing').firstChild;
    return sourceOffset(b,node,4);
  }),4);
  const first=await saved('plain');
  assert.equal(first.match(/<br\b/g)?.length,3);
  assert.ok(first.includes('甲   乙'));
  await toggle(['foldBreaks','preserveSpaces','exportFoldBreaks','exportPreserveSpaces']);
  assert.equal(await count(),3);
  assert.equal(await q('#paper .literal-spacing').count(),0);
  for(const mode of ['plain','html']){
    const html=await saved(mode);
    assert.equal(html.match(/<br\b/g)?.length,2);
    assert.match(html,/甲&nbsp; &nbsp;乙/);
    assert.ok(html.includes('x  y'));
  }
  const streamed=await p.evaluate(async text=>{
    let content='';
    const out=streamHtml('排版','',chunk=>content+=chunk);
    await out.project({text,first:true});return content;
  },text);
  assert.match(streamed,/甲&nbsp; &nbsp;乙/);
  assert.equal(streamed.match(/<br\b/g)?.length,2);
  assert.equal(await p.evaluate(()=>state.text),text);
  assert.equal(await p.evaluate(()=>dirty),false);
});
