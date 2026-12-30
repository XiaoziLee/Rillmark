import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {coldEdge} from './helpers/mac-cold-edge.mjs';

await test(async(p,k,f,q)=>{
  const open=await coldEdge(p,q);
  const tex=String.raw`f(x)=\begin{cases}\dfrac{\sin x}{x} & x\ne 0 \\[5pt] 1 & x=0 \end{cases}`;
  const text='### 函数\n\n$$\n'+tex+'\n$$\n\n下面。';
  const local=()=>p.evaluate(text=>rillNative({type:'opened',name:'函数.md',text,documentId:14}),text);
  for(const large of [false,true]){
    await p.mouse.move(1,1);
    if(!large)await local();
    else{
      await open(text);
      await k.press('Meta+End');await p.waitForFunction(()=>indexReply&&!flow.reading);
      await p.evaluate(()=>indexReply());await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending'));
    }
    const math=q('#paper math[display=block]'),button=q('#paper button.mac-tex-open');
    await math.scrollIntoViewIfNeeded();
    await p.evaluate(()=>document.fonts.ready);
    // The pending and resolved tags can exchange nodes between protocol
    // calls. Read all three boxes in a single layout turn and require
    // actual, nonempty geometry both before and after hover.
    const shape=()=>p.evaluate(()=>['h3','math[display=block]','math>mtable>mtr>mtd:last-child mtext'].map(selector=>{
      const el=paper.querySelector(selector);
      if(!el)throw Error('Missing formula element '+selector);
      const {x,y,width,height}=el.getBoundingClientRect();
      if(!(width>0&&height>0))throw Error('Empty formula element '+selector);
      return {x,y,width,height};
    }));
    const before=await shape();
    assert.equal(await button.count(),1);
    assert.equal(await button.evaluate(el=>getComputedStyle(el).opacity),'0');
    // Locator hover may auto-scroll a replacement node into view again.
    // Move the pointer to the visible ink without altering scroll position.
    const [,box]=before;
    assert.ok(box.y>=0&&box.y+box.height<=620);
    await p.mouse.move(box.x+box.width/2,box.y+box.height/2);
    assert.equal(await button.evaluate(el=>getComputedStyle(el).opacity),'1');
    assert.equal(await button.textContent(),'','the affordance must not leak into copied text');
    assert.deepEqual(await shape(),before);
    const area=await p.evaluate(()=>{
      const {y,height}=paper.querySelector('button.mac-tex-open').getBoundingClientRect();
      return {y,height};
    });
    assert.ok(area.y+area.height<=before[1].y+1&&area.y>=before[0].y+before[0].height-1,JSON.stringify({area,before}));
    if(process.env.RILLMARK_TABLE_SHOT)await p.screenshot({path:'test-results/math-hover-'+large+'.png'});
    await button.click();
    assert.equal(await button.count(),0);
    assert.deepEqual(await f.evaluate(el=>[el.value,el.selectionStart,el===document.activeElement]),
      ['$$\n'+tex+'\n$$',3+tex.length,true]);
    await k.insertText('+4');
    assert.equal(await f.inputValue(),'$$\n'+tex+'+4\n$$');
    await q('.mac-equation .equation-done').click();
    assert.equal(await q('#paper textarea').count(),0);
    assert.ok(await p.evaluate(()=>state.text.endsWith('+4\n$$\n\n下面。')));
    await k.press('Meta+z');
    await p.waitForFunction(()=>!flow.reading&&!dirty);
    await k.press('Escape');
    assert.ok(await p.evaluate(text=>state.text.endsWith(text),text));
    await button.focus();await k.press('Enter');
    assert.ok(await p.evaluate(()=>document.activeElement===active?.field&&!dirty));
    await k.press('Escape');
    await p.evaluate(()=>rillNative({type:'menu',command:'readonly-mode'}));
    assert.equal(await button.count(),0);
    await p.evaluate(()=>rillNative({type:'menu',command:'readonly-mode'}));
  }
},{width:780,height:620});
console.log('Mac math hover is stationary, excluded from text, keyboard reachable and opens at the final TeX character');
