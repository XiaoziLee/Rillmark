import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await p.evaluate(()=>webOpen(new File(['# 清单\n\n- [ ] 检查\n\n','继续\n\n'.repeat(280000)],'清单.md')));
  const box=q('input[type=checkbox]').first();
  await box.click();
  assert(await box.isChecked());
  assert(await p.evaluate(()=>pageEdits.get(0).text.startsWith('# 清单\n\n- [x] 检查')));
  await k.press('Control+End');
  await p.waitForFunction(()=>fileInfo.page>10);
  await k.press('Control+z');
  await p.waitForFunction(()=>!pageEdits.size&&fileInfo.page===0);
  await k.press('Escape');
  assert(!await box.isChecked());
});
console.log('task list toggles participate in continuous scroll undo OK');
