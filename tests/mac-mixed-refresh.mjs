import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(15000);
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const expr='\\frac{a}{b}';
  const source=['### River','> Water','- North\n- South','Sunrise 🌤','[toc]',
    'See $\\eqref{depth}$','$$\nD=\\sqrt{x}\\label{depth}\n$$',
    'Value $'+expr+'$ and $'+expr+'$','| Place | Depth |\n| --- | --- |\n| River | 12 |',
    '\x60\x60\x60js\nlet depth = 12;\n\x60\x60\x60','- [ ] Record','End'];
  const text=parts=>'\ufeff'+parts.map((s,i)=>(i%2?s.replaceAll('\n','\r\n')+'\r\n\r\n':s+'\n\n')).join('');
  const open=async parts=>p.evaluate(text=>{
    state.inline=true;equationTags='all';
    loadFile({name:'River.md',text});
    window.kept=blocks.map(b=>b.node);
    window.renderAll??=renderDocument;
    window.renders=0;
    renderDocument=()=>{renders++;return renderAll()};
  },text(parts));
  const click=i=>q('#paper > section').nth(i).click({position:{x:48,y:14}});
  const check=async(parts,retained=true)=>{
    const result=await p.evaluate(()=>{
      const read=({kind,start,end,html,literalBrackets})=>({kind,start,end,html,literalBrackets});
      return [serialized(),blocks.map(read),macBlocks.paragraphs(renderAll()).map(read),
        renders,kept.slice(4).every((n,i)=>n.isConnected&&blocks[i+4].node===n)];
    });
    assert.equal(result[0],text(parts));
    assert.deepEqual(result[1],result[2]);
    if(retained)assert.deepEqual(result.slice(3),[0,true]);
  };
  await open(source);
  assert.equal(await q('#paper [data-equation]').textContent(),'(1)');
  const lines=source.slice();
  await click(0);
  for(let i=0;i<4;i++){
    await k.press('Meta+ArrowRight');await k.insertText(' 山🌙');
    lines[i]=lines[i].replace(/^[^\n]+/,row=>row+' 山🌙');
    if(i<3)await click(i+1);else await k.press('Escape');
    await check(lines);
  }
  assert.equal(await q('#paper .doc-toc button').textContent(),'River 山🌙');
  // Every target below moved in UTF-16 coordinates. Click a duplicate
  // denominator, then a table cell, a task and a numbered reference.
  await q('#paper mfrac').last().locator('mi').last().click();
  assert.deepEqual(await f.evaluate(el=>[active.start+el.selectionStart,el.value.slice(el.selectionStart,el.selectionEnd)]),
    [lines.join('\n\n').lastIndexOf(expr),expr]);
  await k.insertText('x');const replaced=lines.slice();replaced[7]='Value $'+expr+'$ and $x$';
  assert.equal(await p.evaluate(()=>serialized()),text(replaced));
  await k.press('Meta+z');await k.press('Escape');await check(lines,false);
  for(const kind of ['cell','task','code','reference']){
    await open(source);
    await click(3);await k.press('Meta+ArrowRight');await k.insertText(' longer 🌍');await k.press('Escape');
    const parts=source.slice();parts[3]+=' longer 🌍';await check(parts);
    if(kind==='reference'){
      await q('#paper [data-equation]').click();
      assert.equal(await p.evaluate(()=>state.caret),parts.join('\n\n').indexOf('$$'));
      continue;
    }
    if(kind==='cell'){
      await q('#paper td').last().click();
      await q('.grid-editor input:focus').fill('24');parts[8]=parts[8].replace('12','24');
    }else if(kind==='task'){
      await q('#paper input[type=checkbox]').click();parts[10]='- [x] Record';
    }else{
      await q('#paper pre code').click();assert.equal(await f.inputValue(),parts[9]);
      await f.fill(parts[9].replace('12','24'));parts[9]=parts[9].replace('12','24');
    }
    assert.equal(await p.evaluate(()=>serialized()),text(parts));
    await k.press('Meta+z');await k.press('Escape');parts[8]=source[8];parts[9]=source[9];parts[10]=source[10];
    await check(parts,false);
    await k.press('Meta+z');await k.press('Escape');await check(source,false);
    assert.equal(await p.evaluate(()=>dirty),false);
  }
  // Inserting a TeX command or a definition may change other blocks.
  for(const value of ['New $x$','[depth]: /height','<b>New</b>','## Lake']){
    await open(source);await click(3);await f.fill(value);await k.press('Escape');
    const changed=source.slice();changed[3]=value;await check(changed,false);
    assert.ok(await p.evaluate(()=>renders>0&&!kept.at(-1).isConnected));
  }
});
console.log('Mac prose changes retain nearby equations, numbering, cells and code with accurate shifted editing targets');
