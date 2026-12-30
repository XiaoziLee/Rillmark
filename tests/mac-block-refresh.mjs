import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(12000);
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const source=['### River','> Depth **three**\n>\n> Surface','- Lower\n- Upper','Wind 🌱',
    '> [!TIP]\n>\n> Pause','- [ ] Return','***','Final'];
  const text=lines=>'\ufeff'+lines.map((s,i)=>s+(i%2?'\n\n':'\r\n\r\n')).join('');
  const open=async lines=>p.evaluate(text=>loadFile({name:'River.md',text}),text(lines));
  const click=i=>q('#paper > section').nth(i).click({position:{x:52,y:13}});
  const verify=async lines=>{
    assert.equal(await p.evaluate(()=>serialized()),text(lines));
    const [actual,expected]=await p.evaluate(()=>{
      const describe=({start,end,kind,html})=>({start,end,kind,html});
      return [blocks.map(describe),macBlocks.paragraphs(renderDocument()).map(describe)];
    });
    assert.deepEqual(actual,expected);
  };
  await open(source);
  // Return from a structural rebuild to a normal paragraph without
  // requiring an intervening Escape, click in the margin or file reopen.
  const lines=source.slice();
  await click(0);await f.fill('## New heading');lines[0]='## New heading';
  await click(1);await verify(lines);
  await p.evaluate(()=>{window.last=blocks.at(-2).node});
  for(const [i,next] of [[1,'> Depth **three**\n>\n> Surface 🌙'],[2,'- Lower\n- Upper bank'],
      [3,'Wind 🌱 **calm**'],[4,'> [!TIP]\n>\n> Pause here'],[5,'- [ ] Return soon']]){
    await f.fill(next);lines[i]=next;
    if(i===5)await k.press('Escape');else await click(i+1);
    assert.ok(await p.evaluate(()=>last.isConnected&&blocks.at(-2).node===last));
    await verify(lines);
  }
  assert.equal(await q('.markdown-alert p').last().textContent(),'Pause here');
  await q('#paper input[type=checkbox]').click();lines[5]='- [x] Return soon';await verify(lines);
  for(let i=0;i<7;i++)await k.press('Meta+z');
  await k.press('Escape');await verify(source);
  assert.equal(await p.evaluate(()=>dirty),false);
  // A marker change can merge two lists even across an empty line.
  for(const [from,to] of [['+ One','- One'],['> Rain','- Rain'],['> Rain','> [!NOTE]\n> Rain'],
     ['- Rain','- Rain\n- Snow'],['- Rain','- [x] Rain'],['> Rain','> ### Weather'],['> Rain','> $x$']]){
    const first=from.startsWith('- ')?'Sky':'- Sky';
    const doc=[first,from,'End'];
    await open(doc);await click(1);assert.equal(await f.inputValue(),from);
    await f.fill(to);await k.press('Escape');
    // New breaks use the file's CRLF default, existing LF gaps survive.
    await verify([first,to.replaceAll('\n','\r\n'),'End']);
    await k.press('Meta+z');await k.press('Escape');await verify(doc);
  }
});
console.log('Mac quote and list text refresh in place, new markers and changed list groups reparse safely');
