import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const body='甲:smile::woman_technologist:中间:joy:末尾';
  const source='# 标题\n\n'+body;
  await f.fill(source);await k.press('Escape');
  const para=q('#paper p');
  assert.equal(await para.textContent(),'甲😄👩‍💻中间😂末尾');
  const offsets=await para.evaluate(el=>{
    const node=el.firstChild,b=blocks.find(b=>b.node.contains(node));
    return Array.from({length:node.length+1},(_,i)=>sourceOffset(b,node,i)-b.start);
  });
  assert.equal(offsets[1],1);
  assert.equal(offsets[3],body.indexOf(':woman'));
  for(const index of [4,5,6,7]){
    assert.ok([body.indexOf(':woman'),body.indexOf('中')].includes(offsets[index]));
  }
  assert.equal(offsets[8],body.indexOf('中'));
  assert.equal(offsets.at(-1),body.length);
  // Use the actual browser caret hit test on the left side of the second Han
  // character after the joined glyph, then type without disturbing either alias.
  const point=await para.evaluate(el=>{
    const node=el.firstChild,at=node.data.indexOf('间'),range=new Range();
    range.setStart(node,at);range.setEnd(node,at+1);
    const r=range.getBoundingClientRect();
    return [r.x+r.width*.15,r.y+r.height/2];
  });
  await p.mouse.click(...point);
  assert.equal(await f.evaluate(el=>el.selectionStart),body.indexOf('间'));
  await k.insertText('之');
  assert.equal(await p.evaluate(()=>state.text),source.replace('中间','中之间'));
  await k.press('Control+z');
  assert.equal(await p.evaluate(()=>state.text),source);
});
await test(async(p,k,f,q)=>{
  const source='\\:smile:起:smile: \x60:smile:\x60 **重点:smile:文字** 后:joy:结束';
  await f.fill(source);await k.press('Escape');
  const offsets=await q('#paper p').evaluate(el=>{
    const b=blocks.find(b=>b.node.contains(el));
    const inside=el.querySelector('strong').firstChild,tail=el.lastChild;
    return [sourceOffset(b,inside,inside.data.indexOf('文字')),sourceOffset(b,tail,tail.data.indexOf('结束'))];
  });
  assert.deepEqual(offsets,[source.indexOf('文字'),source.indexOf('结束')]);
});
console.log('emoji source mapping covers adjacent and joined symbols, true pointer clicks, code and formatted spans OK');
