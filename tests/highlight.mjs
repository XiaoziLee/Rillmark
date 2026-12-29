import {test} from './browser.mjs';
import assert from 'node:assert/strict';

const fence = (lang,code) => '~~~' + lang + '\n' + code + '\n~~~';
const load = (page,text) => page.evaluate(text => loadFile({name:'示例.md',text}),text);

await test(async (page,keys,field,q) => {
  const examples = [
    ['rust','pub fn 示例() { let x = "🪐"; /* 中文 */ }','keyword','pub'],
    ['js','const x = "const <b>"; // raw','string','"const <b>"'],
    ['TS','interface Vec { value: number }','key','value'],
    ['python','def foo():\n    return 1.2e-3 # 甲','number','1.2e-3'],
    ['sql',"SELECT 'a''b' -- name",'comment','-- name'],
    ['json','{"标题":true}','literal','true'],
    ['shell','echo $HOME','key','$HOME'],
    ['yaml','a-b: 3','key','a-b'],
    ['css','p { border-color: red; }','key','border-color'],
    ['c++','int main() { return 0; }','call','main']
  ];
  const text = examples.map(([lang,s]) => fence(lang,s)).join('\n\n');
  await load(page,text);
  for (const [i,[lang,s,kind,token]] of examples.entries()) {
    const block = q('#paper .code').nth(i);
    assert.equal(await block.getAttribute('data-language'),lang);
    assert.equal(await block.locator('pre code').textContent(),s + '\n');
    assert.equal(await block.locator('.syntax-'+kind).first().textContent(),token);
  }
  const colours = () => q('.code').first().evaluate(el => {
    const colour = selector => getComputedStyle(el.querySelector(selector)).color;
    return ['code','.syntax-comment','.syntax-keyword','.syntax-string'].map(colour);
  });
  await page.emulateMedia({colorScheme:'light'});
  await page.waitForFunction(()=>document.documentElement.dataset.palette==='light');
  const light = await colours();
  await page.emulateMedia({colorScheme:'dark'});
  await page.waitForFunction(()=>document.documentElement.dataset.palette==='dark');
  const dark = await colours();
  assert.equal(new Set(light).size,4);
  assert.equal(new Set(dark).size,4);
  assert.notDeepEqual(light,dark);
  await q('.syntax-keyword').first().click();
  assert.equal(await field.inputValue(),fence(examples[0][0],examples[0][1]));
  await keys.press('Escape');
  await keys.press('Control+/');
  assert.equal(await field.inputValue(),text);
  assert.ok(!await page.evaluate(() => dirty));
});

await test(async (page,keys,field,q) => {
  const requests = [];
  page.on('request',r => requests.push(r.url()));
  const literal = '<script>window.executed=1</script>\n<img src="https://example.invalid/f" onerror="window.executed=1">\n<svg onload="window.executed=1"></svg> &lt; &amp; 🪐';
  const text = [fence('html',literal),fence('unknown',literal),fence('',literal),
    fence('bad"onclick="oops',literal),'> ~~~javascript\n> function hello() {}\n> ~~~'].join('\n\n');
  await load(page,text);
  assert.equal(await q('#paper pre code').count(),5);
  assert.equal(await q('#paper img,#paper script,#paper svg,#paper [onclick],#paper [onerror]').count(),0);
  for (let i=0;i<4;i++) {
    const code = q('#paper pre code').nth(i);
    assert.equal(await code.textContent(),literal+'\n');
    assert.equal((await code.locator('span').count())>0,i===0);
  }
  assert.equal(await q('blockquote .syntax-call').textContent(),'hello');
  assert.equal(await page.evaluate(() => window.executed),undefined);
  assert.equal(await page.evaluate(() => serialized()),text);
  assert.deepEqual(requests,[]);
});

await test(async (page,keys,field,q) => {
  const big = 'let x = 1;'.repeat(7000);
  const dense = 'let '.repeat(2049);
  const ordinary = 'let '.repeat(2000);
  const text = [big,dense,...Array(7).fill(ordinary)].map(code => fence('rs',code)).join('\n\n');
  await load(page,text);
  const blocks = q('#paper pre code');
  assert.equal(await blocks.first().textContent(),big+'\n');
  assert.equal(await blocks.first().locator('span').count(),0);
  assert.equal(await blocks.nth(1).locator('span').count(),0);
  assert.equal(await q('#paper .syntax-keyword').count(),12000);
  assert.equal(await blocks.last().locator('span').count(),0);
  assert.equal(await blocks.last().textContent(),ordinary+'\n');
  await load(page,fence('rs','let x = 1;'));
  assert.equal(await q('#paper .syntax-keyword').textContent(),'let');
});
console.log('Fenced code colours, source round trips, inert markup, dark mode and rendering limits OK');
