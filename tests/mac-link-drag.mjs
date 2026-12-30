import {test} from './browser.mjs';
import {macStreamProse} from './helpers/mac-stream-prose.mjs';
import {macTextPoint} from './helpers/mac-text-point.mjs';
import assert from 'node:assert/strict';

const links=['[Sea **glass**](https://bay.invalid/glass "Tide")','[Sea](./sea.md)','[Sky](#Blue)'];
const text='### Upstream\n\n> :smile: '+[links[0],...links].join(' and ')+' Sky\n\nSouth bank\n\n';
const disk=s=>'\ufeff'+s.replaceAll('\n','\r\n');
for(const large of [false,true])await test(async(p,k,f,q)=>{
  const requests=[];
  await p.route(/^https?:/,r=>{requests.push(r.request().url());return r.abort()});
  if(!large){
    await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
    await p.reload();await q('body[data-ready]').waitFor();
  }
  const file=large&&await macStreamProse(p,k,q,disk(text)+'z'.repeat(65536));
  const reset=()=>p.evaluate(({large,text})=>{
    if(large){streamSelection.clear();draw()}
    else{syntaxFeatures.emoji=state.inline=true;loadFile({name:'玻璃.md',text})}
  },{large,text:disk(text)});
  const edge=(i,right)=>q('#paper a').nth(i).evaluate((node,right)=>{
    const r=node.getBoundingClientRect();
    return [right?r.right-3:r.left+3,r.top+r.height/2];
  },right);
  const point=offset=>({page:0,offset});
  for(const live of [false,true])for(const [index,link] of links.entries())for(const right of [false,true])for(const reverse of [false,true]){
    await reset();
    if(live)await p.evaluate(at=>draw(at),text.indexOf(' and ')+2);
    const word=right?'Upstream':'bank';
    const x=text.indexOf(word)+2,y=text.lastIndexOf(link)+(right?link.length:0);
    const [a,b]=reverse?[y,x]:[x,y],lo=Math.min(a,b),hi=Math.max(a,b);
    const p1=await macTextPoint(p,word,2),p2=await edge(index+1,right);
    await p.mouse.move(...(reverse?p2:p1));await p.mouse.down();
    await p.mouse.move(...(reverse?p1:p2),{steps:6});await p.mouse.up();
    const why=JSON.stringify({live,large,index,right,reverse});
    const verify=async()=>{
      if(large)return file.check(point(a),point(b),text.slice(lo,hi));
      assert.deepEqual(await p.evaluate(()=>{
        const field=active?.field;
        return field&&[active.start+field.selectionStart,active.start+field.selectionEnd,
          field.selectionDirection,!!active.block.macRange,dirty,serialized()];
      }),[lo,hi,a<b?'forward':'backward',true,false,disk(text)],why);
    };
    await verify();
    const value=reverse?'岸':'';
    if(large)await file.replace(disk(text.slice(0,lo)).length,disk(text.slice(0,hi)).length,value);
    else{
      if(value)await k.insertText(value);else await k.press('Backspace');
      assert.equal(await p.evaluate(()=>serialized()),disk(text.slice(0,lo)+value+text.slice(hi)),why);
      await k.press('Meta+z');
    }
    await verify();
    assert.equal(await q('dialog[open]').count(),0);
  }
  await reset();
  const start=await macTextPoint(p,'Upstream',2);
  await q('#paper a').first().evaluate(tag=>tag.dataset.external='https://stale.invalid');
  await p.mouse.move(...start);await p.mouse.down();
  await p.mouse.move(...await edge(1,true),{steps:6});await p.mouse.up();
  assert.ok(await p.evaluate(()=>!dirty&&!active&&!streamSelection.current));
  assert.deepEqual(requests,[]);
},{width:980,height:780});
console.log('Dragging across a Mac link selects the complete address with its label, preserving exact bytes and direction through undo');
