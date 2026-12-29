import assert from 'node:assert/strict';
import {test} from './browser.mjs';

const tex='E=\\frac{1}{2}mv^2',raw='$$\n'+tex+'\n$$';
await test(async (page,key,field,q)=>{
  await page.emulateMedia({colorScheme:'light'});
  const open=text=>page.evaluate(text=>loadFile({name:'分式.md',text}),text);
  const stateText=()=>page.evaluate(()=>state.text);
  const shot=async name=>{
    if(process.env.RILLMARK_MATH_SHOTS)await q('#paper .block.editing').screenshot({
      path:'test-results/math-mac-'+name+'.png',animations:'disabled'});
  };
  const frame=()=>page.evaluate(()=>{
    const field=active.field,bar=document.querySelector('.mac-equation');
    const rect=n=>n.getBoundingClientRect(),input=rect(field),tools=rect(bar);
    const preview=rect(document.querySelector('.equation-preview'));
    const style=getComputedStyle(field),bg=style.backgroundColor;
    return {below:preview.top>=input.bottom-1,wide:Math.abs(input.width-preview.width)<2,
      shared:tools.top>=input.top&&tools.bottom<=input.top+parseFloat(style.lineHeight)+parseFloat(style.paddingTop)+1,
      above:tools.bottom<=input.top+1,radius:parseFloat(style.borderBottomLeftRadius),
      bg,color:style.color,spill:paper.scrollWidth>paper.clientWidth};
  });
  // A browser on macOS does not receive the desktop affordances.
  await page.evaluate(()=>window.__rillMac=true);
  await open(raw);await q('#paper mfrac').click();
  assert.equal(await q('.mac-equation').count(),0);
  await page.addInitScript(()=>{
    window.messages=[];window.ipc={postMessage:s=>messages.push(JSON.parse(s))};
    window.__rillMac=false;
  });
  await page.reload();await q('body[data-ready]').waitFor();
  await open(raw);await q('#paper mfrac').click();
  assert.equal(await q('.mac-equation').count(),0);
  await page.evaluate(()=>window.__rillMac=true);
  await open('');await field.focus();await key.insertText('$$');await key.press('Enter');
  assert.equal(await field.inputValue(),'$$\n\n$$');
  assert.equal(await field.evaluate(el=>el.selectionStart),3);
  assert.equal(await q('.mac-equation strong').textContent(),'Math');
  assert.equal(await q('.equation-done').textContent(),'✓');
  assert.match(await q('.equation-preview').textContent(),/输入/);
  const light=await frame();
  assert.ok(light.below&&light.wide&&light.shared&&light.radius>=6&&!light.spill,JSON.stringify(light));
  assert.notEqual(light.bg,'rgba(0, 0, 0, 0)');
  await shot('empty');
  await key.insertText(tex);
  assert.equal(await stateText(),raw);
  assert.equal(await q('.equation-preview mfrac').count(),1);
  assert.equal(await q('.equation-preview msup').count(),1);
  await shot('preview');
  await key.press('Meta+Enter');
  assert.equal(await q('.mac-equation,.equation-preview').count(),0);
  assert.equal(await field.inputValue(),'');
  assert.equal(await q('.block.math mfrac').count(),1);
  await key.insertText('后一段');
  const text=raw+'\n\n后一段';
  assert.equal(await stateText(),text);
  await q('#paper mfrac').click();await q('.equation-done').click();
  assert.equal(await stateText(),text);
  assert.equal(await q('.mac-equation').count(),0);
  await q('#paper mfrac').click();await key.press('Meta+/');
  assert.equal(await q('#raw').inputValue(),text);
  assert.equal(await q('.mac-equation').count(),0);
  await key.press('Meta+/');
  assert.equal(await field.inputValue(),raw);
  await q('#export').click();await q('#export-html').click();
  await page.waitForFunction(()=>messages.some(x=>x.op==='exportHtml'));
  const html=await page.evaluate(()=>messages.find(x=>x.op==='exportHtml').html);
  assert.match(html,/<mfrac/);assert.doesNotMatch(html,/mac-equation|equation-done|<textarea/);

  await page.setViewportSize({width:340,height:620});
  await page.emulateMedia({colorScheme:'dark'});
  await open(raw);await q('#paper mfrac').click();
  const dark=await frame();
  assert.ok(dark.below&&dark.wide&&dark.above&&!dark.spill,JSON.stringify(dark));
  assert.notEqual(dark.bg,light.bg);assert.notEqual(dark.color,light.color);
  await shot('narrow');
  await field.fill('$$\n\\frac{\n$$');
  assert.match(await q('.equation-preview').textContent(),/保留/);
  await field.fill(raw.slice(0,-1));
  assert.equal(await q('.mac-equation').count(),0);
  await key.insertText('$');
  assert.equal(await q('.mac-equation').count(),1);
  await page.setViewportSize({width:960,height:700});
  await field.fill('$$x^2$$');
  assert.ok((await frame()).above);
  await key.press('Escape');
  assert.equal(await stateText(),'$$x^2$$');
  assert.equal(await q('.mac-equation').count(),0);
});
console.log('Desktop macOS source card, live math, completion, responsive dark panel and clean export OK');

await test(async(page,key,field,q)=>{
  await page.addInitScript(()=>{
    window.__rillMac=true;
    window.ipc={postMessage(){}};
  });
  await page.reload();await q('body[data-ready]').waitFor();
  const open=text=>page.evaluate(text=>loadFile({name:'输入.md',text}),text);
  const text=()=>page.evaluate(()=>state.text);
  await open('');await field.focus();
  await key.insertText('$$');await key.press('Enter');
  await key.press('Meta+z');assert.equal(await text(),'$$');
  await key.press('Meta+Shift+z');assert.equal(await text(),'$$\n\n$$');
  assert.deepEqual(await field.evaluate(f=>[f.selectionStart,f.selectionEnd]),[3,3]);
  await q('.math-templates-toggle').click();await key.press('Escape');
  assert.equal(await q('.math-templates').count(),0);
  assert.equal(await q('.mac-equation').count(),1);
  await q('.math-templates-toggle').click();await key.press('Enter');
  assert.equal(await q('.equation-preview mfrac').count(),1);
  await key.press('Meta+z');assert.equal(await text(),'$$\n\n$$');

  for(const [l,r] of [['$$','$$'],['\\[','\\]']]){
    const pre='前文📝\n\n',post='\n\n后文',source=pre+l+post;
    await open(source);
    await page.evaluate(i=>draw(i),pre.length+2);
    await key.press('Enter');await key.press('Meta+z');
    assert.equal(await text(),source);
    assert.equal(await field.evaluate(f=>active.start+f.selectionStart),pre.length+2);
    await key.press('Meta+Shift+z');await key.insertText('E=mc^2');
    assert.equal(await text(),pre+l+'\nE=mc^2\n'+r+post);
    assert.equal(await q('.equation-preview msup').count(),1);
  }
  const before='$$\n\\text{甲}\n$$',after=before.replace('甲','乙'),i=before.indexOf('甲');
  await open(before+'\n\n正文');
  await q('#paper math').click();
  const compose=async commit=>{
    await field.evaluate((f,i)=>{
      f.setSelectionRange(i,i+1);
      f.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
      f.setRangeText('yi',i,i+1,'end');
      f.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true,data:'yi'}));
      f.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,metaKey:true,key:'Enter',isComposing:true}));
    },i);
    await q('.equation-done').click();
    assert.equal(await field.inputValue(),before.replace('甲','yi'));
    assert.equal(await text(),before+'\n\n正文');
    assert.equal(await q('.equation-preview mtext').first().textContent(),'甲');
    await field.evaluate((f,[i,commit])=>{
      f.setRangeText(commit?'乙':'甲',i,i+2,'end');
      f.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:commit?'乙':''}));
      f.dispatchEvent(new InputEvent('input',{bubbles:true}));
    },[i,commit]);
  };
  await compose(false);
  assert.deepEqual(await page.evaluate(()=>[state.text,dirty]),[before+'\n\n正文',false]);
  await compose(true);
  assert.equal(await q('.equation-preview mtext').first().textContent(),'乙');
  await key.press('Meta+z');assert.equal(await text(),before+'\n\n正文');
  assert.deepEqual(await field.evaluate(f=>[f.selectionStart,f.selectionEnd]),[i,i+1]);
  await key.press('Meta+Shift+z');assert.equal(await text(),after+'\n\n正文');
  await key.press('Meta+Enter');
  assert.equal(await field.inputValue(),after);
  await key.press('ArrowDown');assert.equal(await field.inputValue(),'正文');
  assert.equal(await text(),after+'\n\n正文');
  assert.ok(await q('#equation-tags').isHidden());
  await q('#mac-show-format').click();
  await q('#equation-tags').selectOption('all');
  await open(raw);await q('#paper mfrac').click();
  const label=q('.equation-preview math > mtable > mtr > mtd:last-child mtext');
  assert.equal(await label.textContent(),'(1)');
  assert.ok(await label.evaluate(el=>{
    const tag=el.getBoundingClientRect(),formula=el.closest('math').getBoundingClientRect();
    return tag.left>formula.left+formula.width*.75&&tag.right<=formula.right+1;
  }));
  if(process.env.RILLMARK_MATH_SHOTS)await q('#paper .block.editing').screenshot({path:'test-results/math-mac-numbered.png'});
  assert.equal(await text(),raw);
});
console.log('macOS formula templates, composition cancel, undo/redo, existing next paragraph and numbering OK');
