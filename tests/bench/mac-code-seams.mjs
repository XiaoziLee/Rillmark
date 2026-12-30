// RILLMARK_MAC_CODE_SEAMS_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {manuscript} from './mac-manuscript.mjs';

export async function macCodeSeams(exercise){
  const page=65536,rows=[];
  let text='\ufeff# Evening\r\n\r\n';
  const fill=n=>{
    const line='river '.repeat(37)+'\r\n\r\n';
    return line.repeat(Math.floor((n-4)/line.length))+'r'.repeat((n-4)%line.length)+'\r\n\r\n';
  };
  for(let n=1;n<=7;n++){
    const id='Moon'+n;
    const head='~~~javascript\r\n',line='const '+id+' = "河',end='🌙";\r\n';
    const full=head+line+end+'~~~';
    const cut=Buffer.byteLength(head+line);
    const split=[0,1,6,head.length-1,cut+1,cut+3,cut+Buffer.byteLength(end)-1,Buffer.byteLength(full)-1][n];
    text+=fill(n*page-split-Buffer.byteLength(text));
    assert.equal(Buffer.byteLength(text)+split,n*page);
    text+=full+'\r\n\r\nDusk '+n+'\n\n';
    rows.push({n,id,full,split});
  }
  const bands=manuscript(text),base=bands.init.parts[0];
  await exercise(base,async({p,key,check,disk,save,history,open})=>{
    const locate=async row=>{
      await p.evaluate(page=>flow.jump({page,offset:0},undefined,false),row.n);
      await p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&!paper.hasAttribute('data-context-pending'));
      const match=p.locator('.flow-run .code pre code').filter({hasText:row.id});
      await match.waitFor({timeout:6000});
      return match;
    };
    let next=base;
    await disk(base);
    for(const row of [...rows].reverse()){
      const {n,full}=row;
      const code=await locate(row);
      await code.locator('.syntax-string').click();
      const field=p.locator('.code.editing textarea');
      const clean=full.replaceAll('\r\n','\n');
      assert.equal(await field.inputValue(),clean);
      await key.press('Meta+ArrowRight');
      await key.press('ArrowLeft');await key.press('ArrowLeft');
      const at=clean.indexOf('🌙')+2;
      await key.press('ArrowDown');
      assert.deepEqual(await p.locator('.fence-custom input').evaluate(e=>[e.value,e.selectionStart,e.selectionEnd]),
        ['javascript',0,10]);
      await key.press('ArrowDown');
      assert.ok(await p.evaluate(n=>active.field.value.trim()==='Dusk '+n&&active.field.selectionStart===0,n));
      await key.press('ArrowUp');await key.press('ArrowUp');
      assert.equal(await field.evaluate(e=>e.selectionStart),at);
      await key.press('Backspace');
      const removed=next.replace(full,full.replace('🌙',''));
      await check(base,removed);await history();await check(base,next);
      assert.equal(await field.evaluate(e=>e.selectionStart),at);
      await history(true);await check(base,removed);
      await key.insertText('🌿');
      next=next.replace(full,full.replace('🌙','🌿'));
      await check(base,next);await key.press('Escape');
    }
    await disk(base);await save('liveSavePages');await disk(next);await check(next,next);
    await open();await check(next,next);await disk(next);
    for(const row of rows){
      const match=await locate(row);
      assert.equal(await match.locator('.syntax-string').textContent(),'"河🌿"');
    }
    console.log(JSON.stringify({bytes:100*2**20,splitOffsets:rows.map(r=>r.split),comparisons:bands.comparisons}));
  },bands);
}
