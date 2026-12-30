// Run with RILLMARK_ENGINE=webkit. Render the sample directly in the shipped editor.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from '../browser.mjs';

const name='一片落叶的速度.md',text=readFileSync('docs/'+name,'utf8');
await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(15000);
  await p.addInitScript(()=>{window.ipc={postMessage(){}};window.__rillMac=true});
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(({text,name})=>{
    rillNative({type:'opened',text,name,documentId:17});
    window.targets=[...paper.querySelectorAll('table,math')];
  },{name,text});
  const assertSource=async source=>assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[source,source!==text]);
  const shot=async label=>{
    await p.mouse.move(3,100);
    await p.evaluate(async()=>{await document.fonts.ready;for(let i=0;i<3;i++)await new Promise(requestAnimationFrame)});
    const geometry=await p.evaluate(()=>[...targets].map(node=>{
      const box=node.getBoundingClientRect();
      return [node.isConnected,Math.round(box.left),Math.round(box.top),Math.round(box.width)];
    }));
    assert.equal(geometry.length,4);
    assert.ok(geometry.every(([shown,x,y,w])=>shown&&x>=0&&x+w<=830&&y>0&&y<770));
    assert.deepEqual(await p.evaluate(()=>[scrollPane.scrollTop,scrollPane.scrollWidth-scrollPane.clientWidth]),[0,0]);
    await p.screenshot({path:'test-results/leaf-'+label+'.png',animations:'disabled',caret:'initial'});
    return geometry;
  };
  assert.equal(await q('.markdown-alert-title svg').count(),1);
  assert.equal(await q('#paper mfrac').count(),1);
  await assertSource(text);
  const before=await shot('read');
  await q('#paper h3').click();await k.press('Meta+ArrowLeft');await k.insertText('清晨，');
  await q('.markdown-alert p').last().click();await k.press('Meta+ArrowRight');
  const edited=text.replace('桥下的记录','清晨，桥下的记录');
  await assertSource(edited);
  const writing=await shot('edit');
  const drift=Math.max(...before.flatMap((a,i)=>a.slice(1).map((n,j)=>Math.abs(n-writing[i][j+1]))));
  console.log('Mounted table and three formulas, maximum movement in px',drift);
  assert.ok(drift<=1);
  await k.press('Meta+z');await k.press('Escape');await assertSource(text);
  await q('#paper mfrac').click();
  assert.ok((await f.inputValue()).includes('\\frac{3\\times 10}'));
  await k.press('Escape');await assertSource(text);
  await q('#paper td').last().click();
  assert.equal(await q('.grid-editor input:focus').inputValue(),'12.5 秒');
  await k.press('Escape');await assertSource(text);
},{width:830,height:780});
