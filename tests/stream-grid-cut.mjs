import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {setup,rectangle,saved,source} from './helpers/long-rows.mjs';

// Synthetic events inspect both representations without replacing the
// user's system clipboard. A failed clipboard write must leave every cell.
async function cut(p,mode='normal'){
  return p.evaluate(mode=>{
    const data=new DataTransfer();
    const event=new ClipboardEvent('cut',{bubbles:true,cancelable:true,clipboardData:data});
    if(mode==='blocked')event.clipboardData.setData=()=>{throw Error('blocked')};
    if(mode==='ignored')event.clipboardData.setData=()=>{};
    if(document.activeElement.dispatchEvent(event))throw Error('native cut was not intercepted');
    return {text:event.clipboardData.getData('text/plain'),html:event.clipboardData.getData('text/html')};
  },mode);
}
await test(async(p,k,f,q)=>{
  await setup(p);
  await rectangle(p,k,1021);
  await k.press('Shift+ArrowRight');
  for(const mode of ['blocked','ignored']){
    const data=await cut(p,mode);
    assert.equal(data.text,'');
    assert.ok(await p.evaluate(()=>!dirty&&!pageEdits.size&&document.activeElement.id==='stream-grid-selection'));
  }
  const {text,html}=await cut(p);
  assert.equal(text,'v1021\tt1021\nv1022\tt1022');
  assert.ok(html.includes('<td>v1021</td>')&&html.includes('<td>t1022</td>'));
  assert.ok(await p.evaluate(()=>dirty&&state.text.includes('| r1021 |  |  |')&&state.text.includes('| r1022 |  |  |')));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  await k.press('Control+y');
  await p.waitForFunction(()=>dirty&&pageEdits.size>0);
  await saved(p,q,source.replace('v1021 | t1021',' | ').replace('v1022 | t1022',' | '));
});
await test(async(p,k,f,q)=>{
  await setup(p);
  await p.evaluate(()=>atData(61));
  await q('.table-fragment input:focus').fill('甲|乙"<script>');
  await k.press('Alt+Shift+ArrowDown');
  const {text,html}=await cut(p);
  assert.equal(text,'"甲|乙""<script>"\nv62');
  assert.ok(!html.includes('<script>')&&html.includes('&lt;script&gt;'));
  await p.evaluate(()=>atData(64));
  await p.evaluate(text=>{
    const event=new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:new DataTransfer()});
    event.clipboardData.setData('text/plain',text);
    document.activeElement.dispatchEvent(event);
  },text);
  await p.waitForFunction(()=>state.text.includes('| r64 | 甲\\|乙"<script> |')&&state.text.includes('| r65 | v62 |'));
  await k.press('Control+z');
  await p.waitForFunction(()=>state.text.includes('| r64 | v64 |'));
  await k.press('Control+z');
  await p.waitForFunction(()=>state.text.includes('| r61 | 甲\\|乙"<script> |'));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size);
});
