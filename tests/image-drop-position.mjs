import {test} from './browser.mjs';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const pictures=await p.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=4;
    const ctx=canvas.getContext('2d');
    const files=['#26a', '#a32'].map((color,i)=>{
      ctx.fillStyle=color;ctx.fillRect(0,0,4,4);
      const png=canvas.toDataURL();
      const name=i?'蓝':'甲';
      const bytes=Uint8Array.from(atob(png.split(',')[1]),c=>c.charCodeAt(0));
      return {file:new File([bytes],name+'.png',{type:'image/png'}),ref:'!['+name+']('+png+')'};
    });
    window.dropFiles=(target,x,y)=>{
      const transfer=new DataTransfer();
      files.forEach(({file})=>transfer.items.add(file));
      const e=new DragEvent('drop',{bubbles:true,cancelable:true,clientX:x,clientY:y,dataTransfer:transfer});
      if(!e.dataTransfer?.files.length)Object.defineProperty(e,'dataTransfer',{value:transfer});
      target.dispatchEvent(e);
      return e.defaultPrevented;
    };
    return files.map(f=>f.ref).join('\r\n\r\n');
  });
  const save=async expected=>{
    const saved=p.waitForEvent('download');
    await q('#save').click();
    const data=await readFile(await (await saved).path());
    assert.equal(data.length,Buffer.byteLength(expected));
    assert.ok(data.equals(Buffer.from(expected)));
  };
  const base='\ufeff不能覆盖👩‍💻\r\n\r\n第二行\r\n末尾';
  await p.evaluate(text=>{loadFile({name:'本地.md',text});draw(0,4)},base);
  assert.ok(await f.evaluate(field=>{
    const r=field.getBoundingClientRect();
    return dropFiles(field,Math.ceil(r.left+1),Math.round(r.top+r.height/2));
  }));
  await p.waitForFunction(()=>dirty);
  assert.equal(await p.evaluate(()=>serialized()),base.replace('不能',pictures+'不能'));
  await k.press('Control+z');await save(base);
  await k.press('Control+y');await save(base.replace('不能',pictures+'不能'));
  await k.press('Control+z');
  const target='正文📌保留';
  const data='\ufeff开始👩‍💻\r\n\r\n'+Array.from({length:500},(_,i)=>'位置'+i+' '+target+'\r\n\r\n').join('')+
    '未访问\r独立\n'+'其他段落\r\n\r\n'.repeat(180000)+'末尾';
  await p.evaluate(async text=>webOpen(new File([text],'滚动.md')),data);
  await k.press('Control+Home');await f.waitFor();
  await f.evaluate(field=>field.setSelectionRange(0,2));
  await p.mouse.move(455,400);
  for(let i=0;i<10;i++){
    await p.mouse.wheel(0,430);
    await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  }
  await p.waitForFunction(()=>active?.field?.getBoundingClientRect().bottom<0&&
    [...paper.querySelectorAll('p')].some(el=>el.getBoundingClientRect().top>220&&el.getBoundingClientRect().top<540));
  assert.ok(await p.evaluate(()=>dropFiles(scrollPane,10,70)));
  assert.ok(await p.evaluate(()=>!dirty&&selection()[1]===2&&pageEdits.size===0));
  const line=await p.evaluate(()=>{
    const el=[...paper.querySelectorAll('p')].find(n=>n.getBoundingClientRect().top>220&&n.getBoundingClientRect().top<540);
    const text=el.textContent;
    const r=document.createRange(),i=text.indexOf('保留');
    r.setStart(el.firstChild,i);r.setEnd(el.firstChild,i+1);
    const rect=r.getBoundingClientRect();
    dropFiles(el,Math.ceil(rect.left+1),Math.round(rect.top+rect.height/2));
    return text;
  });
  assert.ok(line.endsWith(target));
  await p.waitForFunction(()=>dirty);
  const expected=data.replace(line,line.replace('保留',pictures+'保留'));
  await save(expected);
  await k.press('Control+z');await save(data);
  await k.press('Control+y');await save(expected);
});
console.log('Two dropped pictures preserve the old selection, exact scrolled paragraph, mixed endings and one-step history');
