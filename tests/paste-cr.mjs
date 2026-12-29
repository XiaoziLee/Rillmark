import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f)=>{
  for(const [value,plain] of [['甲\r\n乙','甲\n乙'],['甲\r乙','甲\n乙'],['甲\r\r\n乙','甲\n\n乙'],['🌱\r\n\r\n乙','🌱\n\n乙']]){
    await p.evaluate(()=>{
      loadFile({name:'换行.md',text:'\ufeff一\r\n二'});
      draw(0,3,{keepRange:true});
    });
    await f.fill(value);
    const expected='\ufeff'+plain.replaceAll('\n','\r\n');
    const check=async()=>{
      assert.deepEqual(await p.evaluate(()=>[active.field.value.includes('\r'),state.text,serialized(),selection().map(pos=>pos+active.start)]),
        [false,plain,expected,[plain.length,plain.length]]);
    };
    await check();
    await k.press('Control+z');
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),['\ufeff一\r\n二',false]);
    await k.press('Control+y');
    await check();
  }
});
await test(async(p,k,f)=>{
  await p.evaluate(async()=>webOpen(new File(['\ufeff甲\r\n\r\n'+'b'.repeat(PAGE*36)],'长稿.md')));
  await k.press('Control+Home');
  await f.waitFor();
  await k.insertText('行🌏\r\n');
  assert.ok(await p.evaluate(()=>pageEdits.get(0)?.text.startsWith('\ufeff行🌏\r\n甲\r\n\r\n')));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size);
});
console.log('Short CR/CRLF insertions preserve source breaks, UTF-16 caret, undo and redo');
