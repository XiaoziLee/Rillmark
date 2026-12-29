import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const load=text=>p.evaluate(text=>{
    state.inline=true;loadFile({name:'公式与正文.md',text});
  },text);
  const actual=()=>p.evaluate(()=>[state.text,dirty]);
  const para=q('#paper p').first();
  const click=async(selector,at,button='left')=>{
    const point=await para.evaluate((el,[selector,at])=>{
      const node=selector?el.querySelector(selector).firstChild:el.lastChild;
      const i=typeof at==='number'?at:node.data.indexOf(at);
      const r=new Range();r.setStart(node,i);r.setEnd(node,i+1);
      const {x,y,width,height}=r.getBoundingClientRect();return [x+width*.18,y+height*.5];
    },[selector,at]);
    await p.mouse.click(...point,{button});
  };
  // No formula text node, including a generated glyph or root degree,
  // is a legitimate search candidate for the reader's surrounding prose.
  const fixtures=[
    ['令 $\\alpha$*a* 后续','em',0,'a*'],
    ['🙂定义 $\\alpha$，α 是角。',null,'角','角'],
    ['示例 $\\sqrt[3]{x}$，3 次根。',null,'次','次'],
    ['\\(\\alpha\\)**a** $\\alpha$ *a* end','strong',0,'a**'],
    ['单价 $19，\x60$\\alpha$\x60 :smile: $\\alpha$$x_n$，α 与 :woman_technologist: 对照。',null,'照','照'],
    ['符号 $\\quad$*q* 再写','em',0,'q*'],
    ['前 $\\bad$ 和 $\\alpha$*a* 尾','em',0,'a*']
  ];
  for(const [input,selector,at,needle] of fixtures){
    const source='# 样本\n\n'+input,expected=input.indexOf(needle);
    await load(source);
    const offsets=await para.evaluate((el,[selector,at])=>{
      const block=blocks.find(b=>b.node.contains(el));
      const t=selector?el.querySelector(selector).firstChild:el.lastChild;
      const i=typeof at==='number'?at:t.data.indexOf(at);
      return [i,i+1].map(local=>sourceOffset(block,t,local)-block.start);
    },[selector,at]);
    assert.deepEqual(offsets,[expected,expected+1],input);
    await click(selector,at);
    assert.equal(await f.evaluate(el=>el.selectionStart),expected,input);
    assert.equal(await q('.inline-math-tools').count(),0);
    await k.insertText('标');
    assert.deepEqual(await actual(),[source.replace(needle,'标'+needle),true],input);
    await k.press('Control+z');assert.deepEqual(await actual(),[source,false]);
  }

  const sample=fixtures[0][0];
  await load(sample);
  await para.locator('em').evaluate(el=>getSelection().setBaseAndExtent(el.firstChild,0,el.firstChild,1));
  await q('#selection-tools [data-format=strike]').click();
  assert.deepEqual(await actual(),[sample.replace('*a*','*~~a~~*'),true]);
  await k.press('Control+z');assert.deepEqual(await actual(),[sample,false]);
  await load(sample);
  // Right-click selects the word on WebKit but places the caret on Blink.
  // Request exactly the same nonempty range before opening the menu.
  await para.locator('em').evaluate(el=>getSelection().setBaseAndExtent(el.firstChild,0,el.firstChild,1));
  await click('em',0,'right');
  await q('#prose-menu [data-action="bold"]').click();
  assert.deepEqual(await actual(),[sample.replace('*a*','***a***'),true]);
  await k.press('Control+z');assert.deepEqual(await actual(),[sample,false]);

  // Verify both directions at boundaries, including a multi-codepoint alias.
  const before=':smile::woman_technologist:';
  await load(before+'$\\alpha$ :joy:');
  const boundaries=await p.evaluate(()=>{
    const t=state.text,map=emojiProjection(t);
    return [0,t.indexOf(':woman_'),t.indexOf('$'),t.indexOf(':joy:'),t.length]
      .map(i=>[map.display(i),map.source(map.display(i))]);
  });
  assert.deepEqual(boundaries,[[0,0],[2,7],[7,before.length],[16,before.length+9],[18,before.length+14]]);

  // Stale DOM, a reordered span and a truncated source range must fail
  // closed. No fallback can select the first matching TeX command.
  for(const mode of ['changed','extra','bad-range']){
    await load(sample);
    const result=await para.evaluate((el,mode)=>{
      const b=blocks.find(b=>b.node.contains(el)),a=el.querySelector('em').firstChild;
      const math=el.querySelector('math');
      if(mode==='changed')math.firstChild.textContent='β';
      if(mode==='extra')math.after(math.cloneNode(true));
      if(mode==='bad-range'){
        const saved=inlineRanges;
        inlineRanges=(...args)=>saved(...args).map(row=>({...row,start:row.start+1}));
      }
      return [sourceOffset(b,a,0),inlineFormulaOffset(b,math)];
    },mode);
    assert.deepEqual(result,[null,null],mode);
    await click('em',0,'right');
    assert.equal(await q('#prose-menu').count(),0);
    await k.press('Escape'); // dismiss the browser's fallback context menu
    await p.evaluate(()=>getSelection().removeAllRanges());
    await click('em',0);
    assert.equal(await f.count(),0);
    assert.deepEqual(await actual(),[sample,false]);
    assert.match(await q('#toast').textContent(),/源码/,mode);
  }
});
console.log('Formula boundaries protect following prose, real clicks, selection formatting and aliases');
