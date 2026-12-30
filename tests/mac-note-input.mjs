import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;
    window.sent=[];
    window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
    localStorage.setItem('rillmark.tab.formats','1');
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const load=async text=>p.evaluate(text=>{
    state.inline=true;sent.length=0;
    rillNative({type:'opened',name:'Rivers.md',text,documentId:32});
  },text);
  const where=()=>f.evaluate(el=>[el===document.activeElement,active.start+el.selectionStart,active.start+el.selectionEnd]);
  const expect=async(text,dirty=false)=>assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,dirty]);
  const marker=q('#paper .footnote-ref');
  const live=q('.inline-sheet sup.mac-note');
  const def='\r\n\r\n[^bend]: Morning *Sky*.';
  const body='🌊 River[^bend] \x60[^bend]\x60 **Sun** $x^2$ [^bend] still.';
  for(const prefix of ['','### ','> ','- [ ] ']){
    const row=prefix+body,index=row.lastIndexOf('bend');
    const text='\ufeff'+row+def;
    await load(text);
    assert.deepEqual(await marker.allTextContents(),['bend','bend']);
    await marker.last().click();
    const [focus,a,b]=await where();
    assert.ok(focus&&a===b&&a>=index&&a<=index+4,JSON.stringify([prefix,a,index]));
    assert.deepEqual(await live.allTextContents(),['bend','[^bend]']);
    assert.equal(await q('.inline-sheet strong').textContent(),'Sun');
    assert.equal(await q('.inline-sheet msup').count(),1);
    await expect(text);
    await k.insertText('潮');
    await expect('\ufeff'+row.slice(0,a)+'潮'+row.slice(a)+def,true);
    await k.press('Meta+z');await expect(text);
    await k.press('Tab');
    assert.deepEqual(await where(),[true,index+5,index+5]);
    assert.deepEqual(await live.allTextContents(),['bend','bend']);
    await live.first().click();
    assert.deepEqual(await live.allTextContents(),['[^bend]','bend']);
    await live.last().hover();
    await q('#footnote-preview').waitFor();
    assert.equal(await q('#footnote-preview').textContent(),'Morning Sky.');
    await live.last().click({modifiers:['Meta']});
    assert.ok(await q('aside.footnote').evaluate(el=>el===document.activeElement));
    await q('.footnote-back').last().click();
    assert.ok(await marker.last().evaluate(el=>el===document.activeElement));
    await expect(text);
  }
  await load('');
  await f.focus();
  await k.type('River[^bend]');
  assert.equal(await live.textContent(),'bend');
  await k.press('ArrowLeft');
  assert.equal(await live.textContent(),'[^bend]');
  await k.press('ArrowRight');
  await k.type(' **Sun**');
  await k.press('Escape');
  assert.equal(await marker.textContent(),'bend');
  await expect('River[^bend] **Sun**',true);

  const edge='🌊 [^bend]] **Sun**';
  await load(edge+def);
  const after=await marker.evaluate(node=>{
    const r=new Range();r.setStart(node.nextSibling,1);r.collapse(true);
    const box=r.getBoundingClientRect();return [box.left,box.top+box.height/2];
  });
  await p.mouse.click(...after);
  const end=edge.indexOf(']]')+2;
  assert.deepEqual(await where(),[true,end,end]);
  await k.press('Backspace');
  await expect(edge.replace(']]',']')+def,true);
  await k.press('Meta+z');await expect(edge+def);

  const row='A[^bend] [^end](#land) \\[^escape] [^bend].';
  await load(row+def+'\r\n\r\n## Land');
  assert.deepEqual(await marker.allTextContents(),['bend','bend']);
  assert.equal(await q('a[data-heading]').textContent(),'^end');
  await marker.first().click({modifiers:['Meta']});
  assert.ok(await q('aside.footnote').evaluate(el=>el===document.activeElement));
  await marker.last().click();await k.press('Meta+/');
  assert.equal(await f.inputValue(),row+'\n\n[^bend]: Morning *Sky*.\n\n## Land');
  assert.equal(await live.count(),0);
});
console.log('Mac note clicks edit the chosen label. Paired typing, arrows, Tab, hover, navigation and source keep exact offsets');
