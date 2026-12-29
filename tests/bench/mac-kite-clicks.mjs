// Reproduce a stationary click after the pointer has travelled from a
// different paragraph. A genuine drag across paragraphs must stay possible.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from '../browser.mjs';

const name='风筝有多高.md',text=readFileSync('docs/'+name,'utf8');
const body='h=\\sqrt{25^2-15^2}=20';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const show=async()=>{
    await p.evaluate(({name,text})=>rillNative({type:'opened',documentId:1,name,text}),{name,text});
    await p.evaluate(()=>document.fonts.ready.then(()=>true));
  };
  const center=async locator=>{
    const rect=await locator.boundingBox();
    assert.ok(rect?.height&&rect.width);
    return [rect.x+rect.width/2,rect.y+rect.height/2];
  };
  const clean=async()=>assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  await show();
  const from=await center(q('#paper h3').last());
  const numbers=q('#paper p msqrt').first().locator('mn');
  const targets=[await center(numbers.getByText('25',{exact:true})),await center(numbers.getByText('15',{exact:true}))];
  let clicks=0;
  for(const delay of [0,16,65,100])for(const reload of [true,false])for(const [x,y] of targets){
    if(reload)await show();
    await p.mouse.move(...from);
    await p.mouse.click(x,y,{delay});
    assert.deepEqual(await f.evaluateAll(fields=>{
      const el=fields.find(field=>field===document.activeElement);
      return [el?.value.slice(el.selectionStart,el.selectionEnd),!!document.querySelector('.mac-tex-float msqrt'),
        getSelection().toString().includes('这 20 米')];
    }),[body,true,false],JSON.stringify({delay,reload,x,y}));
    await clean();
    await k.press('Escape');
    clicks++;
  }
  // Positive control: moving with the button down should select the quote.
  await p.mouse.move(...targets[0]);await p.mouse.down();
  await p.mouse.move(...from,{steps:12});await p.mouse.up();
  await p.waitForFunction(()=>getSelection().toString().includes('这 20 米'));
  await clean();
  console.log(clicks+' stationary clicks selected only the TeX. A real drag included the quote. Source unchanged.');
},{width:1040,height:705});
