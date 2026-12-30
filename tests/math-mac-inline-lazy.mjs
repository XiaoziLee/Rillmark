import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.ipc={postMessage(){}};
    const prop=Object.getOwnPropertyDescriptor(Element.prototype,'innerHTML');
    window.loads=0;
    Object.defineProperty(Element.prototype,'innerHTML',{...prop,set(value){
      if(this.classList.contains('inline-typeset-math'))window.loads++;
      prop.set.call(this,value);
    }});
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const sheet=q('.inline-sheet'), math=sheet.locator('math');
  const tex='\\frac{x}{y}',term='$'+tex+'$';
  const open=(text,at)=>p.evaluate(({text,at})=>{
    loadFile({name:'Field.md',text});draw(at);
    window.nodes=[...paper.querySelectorAll('.inline-sheet math')];loads=0;
  },{text,at});
  for(const prefix of ['','### ','> ','- [ ] ']){
    const line=prefix+'At （'+term+'），see '+term+'!';
    await open(line,prefix.length);
    assert.equal(await math.count(),2);
    await k.type('A note ');await k.insertText('🌊');
    await k.press('ArrowLeft');await k.press('Shift+ArrowRight');
    assert.deepEqual(await p.evaluate(()=>[loads,...nodes.map(node=>node.isConnected)]),[0,true,true]);
    const updated=line.replace('At','A note 🌊At');
    assert.equal(await f.inputValue(),updated);
    await math.nth(1).locator('mi').last().click();
    assert.deepEqual(await f.evaluate(el=>[el.selectionStart,el.value.slice(el.selectionStart,el.selectionEnd)]),
      [updated.lastIndexOf(tex),tex]);
    await k.insertText('u^2');
    assert.equal(await q('.inline-preview msup').count(),1);
    await k.press('Meta+z');
    assert.equal(await f.inputValue(),updated);
  }
  await open('First '+term+' then '+term+'.',0);
  await math.nth(1).locator('mi').last().evaluate(el=>{el.textContent='z'});
  await k.type('X');
  assert.deepEqual(await math.allTextContents(),['xy','xy']);
  assert.ok(await p.evaluate(()=>loads>=2));
  await f.fill('First **'+term+'** then $u^2$.');
  assert.equal(await sheet.locator('strong mfrac').count(),1);
  assert.equal(await sheet.locator('msup').count(),1);
  await k.type('Y');
  assert.deepEqual(await math.allTextContents(),['xy','u2']);
  assert.equal(await sheet.locator('.inline-typeset-math:empty').count(),0);
});
console.log('Typing beside Mac formulas skips duplicate MathML parsing, repairs stale glyphs and fills nested fallbacks');
