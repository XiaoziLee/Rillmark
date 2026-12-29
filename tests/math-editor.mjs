import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(page,key,field,q)=>{
  // A math click has no direct mapping to an internal TeX token. Resume
  // inside the delimiters, without affecting deliberate source selections.
  for(const [open,close] of [['$$','$$  '],['$$\n','\n$$'],['\\[\n','\n\\]'],['~~~~ math\n','\n~~~~']]){
    const source=open+'x'+close;
    await page.evaluate(text=>loadFile({name:'edit.md',text}),source);
    await q('.block.math math').click();
    assert.deepEqual(await field.evaluate(el=>[el.selectionStart,el.selectionEnd]),[open.length+1,open.length+1]);
    await key.type('^2');
    assert.equal(await field.inputValue(),open+'x^2'+close);
    assert.equal(await q('.equation-preview msup').count(),1);
    await key.press('Control+z');
    assert.equal(await field.inputValue(),source);
    await q('.equation-done').click();
    assert.deepEqual(await page.evaluate(()=>[state.text,dirty,!!active]),[source,false,false]);
  }
  await page.evaluate(()=>loadFile({name:'edit.md',text:'$$\n\\frac{x}{\\sqrt{2}}\n$$'}));
  await q('.block.math mfrac').click();
  const size=()=>page.evaluate(()=>{
    const field=active.field.getBoundingClientRect();
    const preview=document.querySelector('.equation').getBoundingClientRect();
    return {beside:preview.left>=field.right-1,below:preview.top>=field.bottom-1,
      width:preview.width,spill:paper.scrollWidth>paper.clientWidth,caret:active.field.selectionStart};
  });
  const wide=await size();
  assert.ok(wide.beside&&!wide.below&&!wide.spill&&wide.width>300,JSON.stringify(wide));
  if(process.env.RILLMARK_MATH_SHOTS)await page.screenshot({path:'test-results/math-editor.png'});
  await page.setViewportSize({width:360,height:700});
  const narrow=await size();
  assert.ok(!narrow.beside&&narrow.below&&!narrow.spill&&narrow.width>280,JSON.stringify(narrow));
  assert.equal(wide.caret,narrow.caret);
  await key.insertText('+x'.repeat(60));
  assert.equal((await size()).spill,false);
  assert.ok(await q('.equation-preview math').evaluate(el=>{
    const scroller=[el,el.parentElement].find(node=>node.scrollWidth>node.clientWidth&&
      /^(auto|scroll)$/.test(getComputedStyle(node).overflowX)&&node.clientWidth>0);
    if(!scroller)return false;
    scroller.scrollLeft=scroller.scrollWidth;
    const last=[...el.querySelectorAll('mi')].at(-1).getBoundingClientRect();
    const box=scroller.getBoundingClientRect();
    return scroller.scrollLeft>0&&last.right<=box.right+1&&last.left>=box.left-1;
  }));
  await field.fill('$$\n\\frac{\n$$');
  assert.match(await q('.equation-preview').textContent(),/保留/);
  await field.fill('$$\n\\frac{1}{2}\n$$');
  assert.equal(await q('.equation-preview mfrac').count(),1);
  await field.fill('$$\n\\frac{1}{2}\n$');
  assert.equal(await q('.equation-tools,.equation').count(),0);
  await key.type('$');
  assert.equal(await q('.equation-tools').count(),1);
});
console.log('Math edit positioning, non-mutating finish, responsive live preview and error recovery OK');
