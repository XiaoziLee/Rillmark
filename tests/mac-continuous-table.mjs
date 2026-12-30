import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {coldEdge} from './helpers/mac-cold-edge.mjs';

for(const width of [554,1060])await test(async(p,k,f,q)=>{
  const open=await coldEdge(p,q);
  await p.evaluate(()=>{state.inline=true});
  const source='### 每日记录\n\n| 时间 | 记录 |\n| --- | ---: |\n| 上午 | **山光** |\n| 下午 | $x^2$ |\n\n窗边。';
  const point=async strong=>strong.evaluate(el=>{
    const range=new Range();
    range.setStart(el.firstChild,1);range.setEnd(el.firstChild,2);
    const rect=range.getBoundingClientRect();return [rect.left+1,rect.top+rect.height/2];
  });
  const cell=q('.grid-editor input:focus');
  const shape=()=>q('#paper th,#paper td').evaluateAll(nodes=>nodes.map(el=>{
    const {left,top,width,height}=el.getBoundingClientRect();
    return [left,top,width,height];
  }));
  for(const large of [false,true]){
    if(!large){
      await p.evaluate(text=>rillNative({type:'opened',text,name:'密集.md',documentId:1}),
        source+'\n\n'+'正文。\n\n'.repeat(4100));
    }else{
      await open(source);
      await k.press('Meta+End');await p.waitForFunction(()=>indexReply&&!flow.reading);
      await p.evaluate(()=>indexReply());await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending'));
    }
    const strong=q('#paper td strong');
    await strong.scrollIntoViewIfNeeded();
    const before=await shape();
    assert.equal(before.length,6);
    await p.mouse.click(...await point(strong));
    assert.deepEqual(await cell.evaluate(el=>[el.value,el.selectionStart]),['**山光**',3]);
    const after=await shape();
    assert.equal(after.length,before.length);
    assert.ok(before.flat().every((n,i)=>Math.abs(n-after.flat()[i])<1),JSON.stringify({before,after,width,large}));
    const bar=await q('.mac-grid .grid-bar').boundingBox(),title=await q('#paper h3').boundingBox();
    assert.ok(bar&&title&&bar.y>=title.y+title.height&&bar.y+bar.height<=before[0][1],
      JSON.stringify({bar,title,before}));
    assert.equal(await q('.mac-grid .grid-remove').count(),0);
    assert.ok(await q('.mac-grid-face msup').isVisible());
    await k.insertText('新');await k.press('Tab');
    assert.equal(await cell.inputValue(),'下午');
    assert.equal(await q('.mac-grid-face strong').textContent(),'山新光');
    const m=await q('.mac-grid-face msup').boundingBox();
    await p.mouse.click(m.x+m.width/2,m.y+m.height/2);
    assert.deepEqual(await cell.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd]),['$x^2$',1,4]);
    await k.press('ArrowRight');assert.deepEqual(await cell.evaluate(el=>[el.value,el.selectionStart]),['$x^2$',4]);
    await k.insertText('+1');await k.press('Shift+Tab');
    assert.equal(await q('.mac-grid-face math').textContent(),'x2+1');
    await k.press('Meta+z');
    assert.equal(await cell.inputValue(),'$x^2$');
    await k.press('Meta+z');
    assert.deepEqual(await cell.evaluate(el=>[el.value,el.selectionStart]),['**山光**',3]);
    assert.ok(await p.evaluate(()=>!dirty));
    if(process.env.RILLMARK_TABLE_SHOT&&large)await p.screenshot({path:'test-results/grid-'+width+'.png'});
  }
},{width,height:610});
console.log('Mac continuous full tables keep cell geometry, inline math and exact click locations through Tab, edits and undo');
