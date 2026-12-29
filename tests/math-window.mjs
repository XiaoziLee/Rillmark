import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  const result=await p.evaluate(()=>{
    const chunks=['🧪 $\\eqref{b}$','$$\\newcommand{\\sq}[1]{#1^2}$$',
      '~~~tex\n$$code$$\n~~~','$$\\sq{y}\\label{b}$$','$\\ref{b}$'];
    state.text=chunks.join('\n\n');state.inline=true;equationTags='all';
    let end=-2;
    const runs=chunks.map(text=>({start:end+2,end:end+=text.length+2}));
    const store={};
    const item=i=>renderMathRun(runs[i],runs,store,null)[0];
    // Rendering out of order and remounting after viewport offset mutation
    // must yield the same number and local source range.
    const first=item(4),second=item(3);
    first.start+=runs[4].start;first.node=document.body;
    const forward=item(0),again=item(4),code=item(2);
    state.inline=false;
    const plain=item(0);
    state.inline=true;equationTags='none';
    const noTags=item(3);
    state.text=state.text.replace('#1^2','#1_2');
    const changed=item(3);
    return {first: first.html,second,forward,again,code,plain,noTags,changed};
  });
  assert.match(result.first,/>2</);
  assert.match(result.second.html,/<msup>/);
  assert.match(result.forward.html,/\(2\)/);
  assert.equal(result.forward.end,14);
  assert.equal(result.again.start,0);
  assert.equal(result.again.node,undefined);
  assert.equal(result.code.kind,'code');
  assert.doesNotMatch(result.plain.html,/<math/);
  assert.doesNotMatch(result.noTags.html,/\(2\)/);
  assert.match(result.changed.html,/<msub>/);
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(()=>{
    const pad='text '.repeat(72)+'\n\n';
    const text='$$\\newcommand{\\sq}[1]{#1^2}$$\n\n'+pad.repeat(14)+
      '$$\\sq{y}\\label{b}$$\n\n'+pad.repeat(14)+'见 $\\eqref{b}$\n\n';
    const file=new File([text,pad.repeat(5900)],'equations.md');
    state.inline=true;equationTags='all';
    return webPage(file,0,true);
  });
  await q('.flow-run').first().waitFor();
  await p.evaluate(()=>flow.jump({page:0,offset:state.text.indexOf('$$\\sq{y}')+3}));
  assert.match(await f.inputValue(),/\\sq/);
  assert.match(await q('.equation-preview').textContent(),/\(2\)/);
  await f.fill('$$\\sq{z}\\label{b}$$');
  assert.equal(await q('.equation-preview msup').count(),1);
  await k.press('Control+Enter');
  await p.evaluate(()=>flow.jump({page:0,offset:state.text.indexOf('见 $')},undefined,false));
  assert.match(await q('[data-equation]').first().textContent(),/\(2\)/);
});
console.log('math runs share numbering, commands, two-way references and live previews');
