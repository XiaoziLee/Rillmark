import {test} from './browser.mjs';
import assert from 'node:assert/strict';

for(const large of [false,true])await test(async(p,k,f,q)=>{
  const line='🌏**==首个 高亮==** H~2~O x^3^ ~~旧~~ '+String.fromCharCode(96)+'==代码=='+String.fromCharCode(96)+' ==未完=';
  await p.evaluate(async({large,line})=>{
    Object.assign(syntaxFeatures,{highlight:true,subscript:true,superscript:true});
    const text=line+'\r\n\r\n末段\n';
    if(large)await webOpen(new File([text,'长文\n\n'.repeat(300000)],'标记.md'));
    else loadFile({name:'标记.md',text});
    draw(line.length);
  },{large,line});
  await k.insertText('=');
  const sheet=q('.inline-sheet');
  assert.deepEqual(await sheet.locator('mark,sub,sup,del,code').allTextContents(),
    ['首个 高亮','2','3','旧','==代码==','未完']);
  assert.equal(await sheet.locator('strong mark').textContent(),'首个 高亮');
  assert.equal(await sheet.locator('.inline-mark').count(),0);
  const click=async(selector,offset=0)=>{
    const [x,y]=await sheet.locator(selector).first().evaluate((node,offset)=>{
      const range=new Range();
      range.setStart(node.firstChild,offset);range.setEnd(node.firstChild,offset+1);
      const b=range.getBoundingClientRect();return [b.x+1,b.y+b.height/2];
    },offset);
    await p.mouse.click(x,y);
  };
  await click('sub');
  assert.deepEqual(await sheet.locator('.inline-mark').allTextContents(),['~','~']);
  assert.equal(await f.evaluate(el=>el.selectionStart),line.indexOf('2'));
  await k.insertText('1');
  assert.equal(await sheet.locator('sub').textContent(),'12');
  await k.press('Control+z');
  await p.waitForFunction(()=>document.querySelector('.inline-sheet sub')?.textContent==='2');
  await click('mark',1);
  assert.equal(await f.evaluate(el=>el.selectionStart),line.indexOf('个'));
  assert.deepEqual(await sheet.locator('.inline-mark').allTextContents(),['**','==','==','**']);
  await click('del',0);
  assert.deepEqual(await sheet.locator('.inline-mark').allTextContents(),['~~','~~']);
  await click('sup');
  assert.deepEqual(await sheet.locator('.inline-mark').allTextContents(),['^','^']);
  // No source change and no field replacement: a syntax change alone
  // must invalidate the cached layout.
  await p.evaluate(()=>{
    Object.assign(syntaxFeatures,{highlight:false,subscript:false,superscript:false});
    localInline.project(active.field);
  });
  assert.equal(await sheet.locator('mark,sub,sup').count(),0);
  assert.equal(await sheet.locator('del').textContent(),'旧');
  assert.equal(await f.inputValue(),line+'=');
  assert.ok(await p.evaluate(source=>state.large?
    flow.store.pieces[0].raw.startsWith(source):serialized()===source,line+'=\r\n\r\n末段\n'));
});
