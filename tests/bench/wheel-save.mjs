// Use the unmodified browser and document_io bridge in history-threshold.mjs.
// RILLMARK_WHEEL_ONLY=1 node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const id=n=>'R'+String(n).padStart(5,'0');
const token='👩🏽‍💻';
const prefix=n=>id(n)+' x';
function row(n){
  const start=prefix(n)+token+' **测量** 中文 e\u0301 ';
  const end=n%3===0?'\n\n':'\r\n\r\n';
  return start+'i'.repeat(1024-Buffer.byteLength(start+end))+end;
}
const original='\ufeff'+Array.from({length:3200},(_,i)=>row(i)).join('')+'没有末尾换行🌱';

export async function wheelSave(exercise){
  await exercise(original,async({p,key,open,check,disk,history,save})=>{
    const viewport=p.locator('#scroll');
    const wait=()=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    const read=()=>p.evaluate(()=>{
      const view=scrollPane.getBoundingClientRect();
      const rows=[];
      for(const el of paper.querySelectorAll('.flow-run p')){
        const r=el.getBoundingClientRect();
        if(r.top<view.top+5||r.bottom>view.bottom-5)continue;
        const label=el.textContent.match(/^R(\d{5}) x/);
        if(label)rows.push(Number(label[1]));
      }
      return {rows,first:flow.store.pieces[0].page,reading:flow.reading};
    });
    const visits=new Set();
    let steps=0;
    async function scroll(direction,limit){
      await viewport.hover();
      for(let i=0;i<220;i++){
        await p.mouse.wheel(0,direction*635);
        steps++;
        await wait();
        const {rows,first,reading}=await read();
        visits.add(first);
        if(reading||!rows.length)continue;
        const target=rows[Math.floor(rows.length/2)];
        if((target-limit)*direction<0)continue;
        // Pick a real visible paragraph. No flow.jump or source-position
        // injection is used to choose the window or to enter editing.
        const line=p.locator('.flow-run p').filter({hasText:prefix(target)+token});
        await line.click();
        const selected=await p.evaluate(()=>{
          const f=active?.field;
          return f===document.activeElement?f.value.slice(0,32):null;
        });
        assert.equal(selected,row(target).slice(0,32));
        return target;
      }
      throw Error('Scroll did not reach '+limit+' '+JSON.stringify(await read()));
    }
    await p.waitForFunction(()=>!!flow.store&&!pageBusy&&!flow.reading&&!!paper.querySelector('.flow-run p'));
    let base=original;
    const change=async(index,insert,model)=>{
      const marker=prefix(index)+token;
      assert.equal(model.indexOf(marker),model.lastIndexOf(marker));
      assert.ok(model.includes(marker));
      await p.evaluate(at=>active.field.setSelectionRange(at,at),prefix(index).length);
      await key.press('Delete');
      const without=model.replace(marker,prefix(index));
      await check(base,without);
      await history();await check(base,model);
      await history(true);await check(base,without);
      await key.insertText(insert);
      const edited=model.replace(marker,prefix(index)+insert);
      await check(base,edited);
      await key.press('Escape');
      await p.waitForFunction(tag=>[...paper.querySelectorAll('p')].some(el=>
        el.textContent.includes(tag)&&el.querySelector('strong')?.textContent==='测量'),prefix(index)+insert);
      return edited;
    };
    const first=await scroll(1,210);
    const a=await change(first,'甲🌿',original);
    const second=await scroll(1,407);
    const b=await change(second,'乙🍁',a);
    const third=await scroll(-1,140);
    const c=await change(third,'丙🌾',b);
    assert.ok(visits.size>=3,'must rebind multiple Rust read windows');
    await disk(original);
    const commit=async text=>{
      await save('liveSavePages');
      base=text;
      await disk(text);await check(text,text);
    };
    // The edits on both sides of each save remain independently undoable.
    await commit(c);
    const minus=b.replace(prefix(third)+token,prefix(third));
    await history();await check(c,minus);
    await history();await check(c,b);await disk(c);
    await commit(b);
    await history(true);await check(b,minus);
    await history(true);await check(b,c);await disk(b);
    await commit(c);
    await open();await disk(c);await check(c,c);
    console.log(JSON.stringify({steps,windows:[...visits],rows:[first,second,third],
      bytes:Buffer.byteLength(c),sha256:createHash('sha256').update(c).digest('hex')}));
  });
}
