import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCells} from './helpers/mac-cells.mjs';

await test(async(p,k,f,q)=>{
  const {cell,open,expect,select}=await macCells(p,k,q);
  await p.evaluate(()=>state.inline=true);
  const preview=q('.inline-preview');
  for(const mode of ['short','fragment','paged'])for(const [a,b] of [['$','$'],['\\(','\\)']]){
    const left='🌙\\|光<Br />**N** $y$ / '+a,right=b+' / $z$.';
    const whole=body=>left+body+right;
    const visible=body=>whole(body).replace('\\|','|').replace('<Br />','\n');
    const at=visible('').length-right.length;
    const visit=async(body,offset)=>{
      const check=await open(mode,whole(body));
      await select(at+offset);await preview.waitFor();
      return async(text,pos)=>{
        await check(whole(text));await expect(visible(text),at+pos);
        assert.deepEqual(await q('.mac-cell-sheet math').allTextContents(),['y','z']);
        assert.equal(await preview.isVisible(),true);
      };
    };
    let verify=await visit('f^{(n)}(x)',5);
    await k.type(')}');await verify('f^{(n)}(x)',7);
    await k.type('+');await verify('f^{(n)}+(x)',8);
    await k.press('Meta+z');await verify('f^{(n)}(x)',7);
    verify=await visit('x^',2);
    await k.type('{');await verify('x^{}',3);
    await k.type('3}');await verify('x^{3}',5);
    assert.equal(await preview.locator('msup').count(),1);
    await k.press('Meta+z');await verify('x^{}',3);
    await k.press('Meta+z');await verify('x^',2);
    await k.press('Meta+Shift+z');await verify('x^{}',3);
    verify=await visit('x_{[]}',4);
    await k.press('Backspace');await verify('x_{}',3);
    await k.press('Meta+z');await verify('x_{[]}',4);
    await k.press('Meta+Shift+z');await verify('x_{}',3);
    verify=await visit('a+b',1);
    await k.type('(');await verify('a(+b',2);
  }
  for(const [start,end,key,result] of [
    ['\\(x','\\)',')','\\(x)\\)'],
    ['$x\\','}$','}','$x\\}}$'],
    ['\\(x\\{','}\\)','Backspace','\\(x\\}\\)'],
    ['`$f(x',')$`',')','`$f(x))$`'],
    ['Plain (',')',')','Plain ())']
  ]){
    const check=await open('short',start+end);
    await select(start.length);
    if(key==='Backspace')await k.press(key);else await k.type(key);
    await check(result);
  }
  const check=await open('short','$f(x)$');
  await select(4);await preview.waitFor();
  assert.ok(await cell.evaluate(el=>el.dispatchEvent(new InputEvent('beforeinput',
    {bubbles:true,cancelable:true,isComposing:true,inputType:'insertText',data:')'}))));
  await check('$f(x)$');
  await p.evaluate(()=>pairSettings.bracket=false);
  await k.type(')');await check('$f(x))$');
});
console.log('Mac cell TeX skips existing closers, pairs groups and undoes with exact breaks, escapes and row bytes');
