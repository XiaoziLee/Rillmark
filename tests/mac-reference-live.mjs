import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
    localStorage.setItem('rillmark.tab.formats','1');
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const refs='\n\n[潮水]: #潮汐\n[海湾]: ./bay.md "港口"\n[图]: dawn.png\n\n## 潮汐';
  const open=(text,end)=>p.evaluate(({text,end})=>{
    sent.length=0;
    rillNative({type:'opened',name:'Tide.md',text,documentId:23});
    if(end!=null)draw(end);
  },{text,end});
  const selected=()=>f.evaluate(el=>[active.start+el.selectionStart,active.start+el.selectionEnd]);
  const links=q('.inline-sheet a');
  const math=q('.inline-sheet mfrac');
  for(const prefix of ['','### ','> ','- [x] ','- 早晨\n- ',':smile: ']){
    const line=prefix+'[**晨光**][潮水]潮水';
    const text=line+refs;
    await open(text);
    const point=await q('#paper a[data-heading]').first().evaluate(a=>{
      const node=a.nextSibling;
      const r=document.createRange();r.setStart(node,1);r.collapse(true);
      const rect=r.getBoundingClientRect();
      return [rect.left,rect.top+rect.height/2];
    });
    await p.mouse.click(...point);
    assert.deepEqual(await selected(),[line.length-1,line.length-1],line);
    await k.insertText('新');
    assert.equal(await p.evaluate(()=>serialized()),text.replace(']潮水',']潮新水'));
    assert.equal(await links.locator('strong').textContent(),'晨光');
    assert.equal(await q('.inline-sheet').evaluate(el=>el.textContent.includes('[潮水]')),false);
    await k.press('Meta+z');
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  }
  const line='🌊 ![日出][图] [海湾][] 和 [**晨光**][潮水]、[潮水]，\\(\\frac{3}{4}\\) [未知]';
  const text='\ufeff'+line+refs.replace('\n\n','\r\n\r\n');
  await open(text,line.length);
  assert.deepEqual(await links.allTextContents(),['海湾','晨光','潮水']);
  assert.ok((await q('.inline-sheet').textContent()).endsWith('[未知]'));
  assert.equal(await math.count(),1);
  await p.evaluate(()=>{
    window.savedNodes=[...paper.querySelectorAll('.inline-sheet :is(img,mfrac)')];
  });
  await links.nth(1).click();
  const id=q('.inline-sheet .mac-link-address');
  assert.equal(await id.textContent(),'潮水');
  assert.equal(await q('.inline-sheet').evaluate(el=>el.textContent.includes('[**晨光**][潮水]')),true);
  await id.click();
  const [a,b]=await selected();
  assert.ok(a===b&&a>=line.indexOf('潮水')&&a<=line.indexOf('潮水')+2);
  await f.evaluate(el=>{
    const at=el.value.indexOf('潮水');el.setSelectionRange(at,at+2,'backward');
  });
  await k.insertText('海湾');
  const edited=text.replace('[潮水]','[海湾]');
  assert.equal(await p.evaluate(()=>serialized()),edited);
  await k.press('Tab');
  const at=line.indexOf('潮水')+3;
  assert.deepEqual(await selected(),[at,at]);
  assert.equal(await id.count(),0);
  assert.ok(await p.evaluate(()=>savedNodes.length===2&&savedNodes.every(n=>n.isConnected)));
  await k.press('Meta+z');assert.equal(await p.evaluate(()=>serialized()),text);
  await k.press('Meta+Shift+z');assert.equal(await p.evaluate(()=>serialized()),edited);
  await k.press('Meta+s');
  assert.equal(await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1).text),edited);
  await k.press('Escape');
  assert.equal(await q('#paper a[data-document]').count(),2);
  assert.equal(await q('#paper a[data-heading]').count(),1);
  await open(edited);
  await q('#paper a[data-heading]').first().click();
  assert.equal(await id.count(),0);
  assert.ok((await q('.inline-sheet').textContent()).includes('、[潮水]，'));
  assert.equal(await math.count(),1);
  assert.equal(await p.evaluate(()=>sent.some(m=>m.op==='openLink')),false);
});
console.log('Mac reference labels stay live beside images and fractions, skip hidden IDs, and save only the edited reference');
