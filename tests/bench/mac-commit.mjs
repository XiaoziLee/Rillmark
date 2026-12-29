// Exercise the real Rust rename while withholding its final acknowledgement.
// The committed file, the still-visible field and the next generation have
// three distinct values. None of those can be used as the byte oracle.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {source} from './mac-tail.mjs';

export async function macCommit(exercise){
  await exercise(source,async({p,key,edit,open,history,save,check,disk})=>{
    const at=s=>source.replace('尾声🌙','尾声🌙'+s);
    await edit(52,'尾声🌙','尾声🌙新');
    await check(source,at('新'));
    await save('finishLiveSave',async()=>{
      await disk(at('新'));
      await key.type('###');
      await key.insertText('明');
      assert.equal(await p.evaluate(()=>document.activeElement.value),'尾声🌙新###明');
      await check(source,at('新'));
    });
    await check(at('新'),at('新###明'));await disk(at('新'));
    await history();await check(at('新'),at('新'));
    await history(true);await check(at('新'),at('新###明'));
    await save('finishLiveSave',async()=>{
      await key.press('Backspace');
      await key.insertText('🌱');
      await key.press('Backspace');
      await key.insertText('月');
    });
    await disk(at('新###明'));await check(at('新###明'),at('新###月'));
    await history();await check(at('新###明'),at('新###明'));
    await history(true);await check(at('新###明'),at('新###月'));
    await save('liveSavePages');await disk(at('新###月'));await open();
    await check(at('新###月'),at('新###月'));await disk(at('新###月'));
    console.log('Reopened',Buffer.byteLength(at('新###月')),'bytes',createHash('sha256').update(at('新###月')).digest('hex'));
  });

  const header='seed\r\n\r\n',row='z'.repeat(60)+'\r\n\r\n';
  const prefix=(header+row.repeat(1023)).padEnd(65504,'a')+'\r\n\r\n';
  const boundary=prefix+'anchor🌙\r\n\r\n'+row.repeat(37888);
  const shifted=boundary.replace('seed','中文'.repeat(90)).replace('anchor','山路');
  const typed=shifted.replace('山路🌙','山路向前🌙');
  await exercise(boundary,async({p,key,edit,save,check,disk,history,open})=>{
    await edit(0,'seed','中文'.repeat(90));
    await edit(0,'anchor','山路');
    await check(boundary,shifted);
    await save('finishLiveSave',async()=>{
      await key.insertText('向前');
      assert.ok(await p.evaluate(()=>document.activeElement.value.includes('山路向前🌙')));
    });
    await check(shifted,typed);await disk(shifted);
    assert.equal(await p.evaluate(()=>flow.cursor().page),1);
    await history();await check(shifted,shifted);
    await history(true);await check(shifted,typed);
    await save('liveSavePages');
    await disk(typed);await open();await check(typed,typed);
    console.log('Final acknowledgement moved the insertion from page 0 to page 1. Both saves verified.');
  });

  // A real cell moves to a different physical page on commit. Neither
  // the synthetic repeated header nor a same-valued sibling may be edited.
  const fixed=s=>s.padEnd(62,' ')+'\r\n';
  const head=fixed('| ID | Value | Tail |')+fixed('| --- | :---: | ---: |');
  const table=head+Array.from({length:35000},(_,i)=>fixed('| r'+i+' | 月🌙 | t'+i+' |')).join('');
  await exercise(table,async({p,key,save,check,disk,history,open})=>{
    const cell=p.locator('#paper .table-fragment input:focus');
    const focus=n=>p.evaluate(n=>{
      const at=state.text.indexOf('| r'+n+' |');
      if(at<0)throw Error('missing table row '+n);
      draw(at+2,at+2,{fragmentRow:at,col:1,still:true});
    },n);
    const padding='长'.repeat(90);
    const saved=table.replace('| r2 | 月🌙 |','| r2 | '+padding+' |');
    const edited=saved.replace('| r959 | 月🌙 |','| r959 | 月明\\|夜 |');
    await focus(2);await cell.fill(padding);
    await focus(959);
    await cell.evaluate(el=>el.setSelectionRange(1,3,'backward'));
    assert.equal(await p.evaluate(()=>streamGridPath.capture().point.page),0);
    await save('finishLiveSave',async()=>{
      await key.insertText('明|夜');
      await disk(saved);
    });
    await cell.waitFor();
    assert.equal(await cell.inputValue(),'月明|夜');
    assert.equal(await p.evaluate(()=>streamGridPath.capture().point.page),1);
    await check(saved,edited);await disk(saved);
    const range=()=>cell.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd,el.selectionDirection]);
    await key.press('Meta+z');await cell.waitFor();await check(saved,saved);
    assert.deepEqual(await range(),['月🌙',1,3,'backward']);
    await key.press('Meta+Shift+z');await cell.waitFor();await check(saved,edited);
    assert.deepEqual((await range()).slice(0,3),['月明|夜',4,4]);
    await save('liveSavePages');await disk(edited);
    await open();await check(edited,edited);await disk(edited);
    console.log('35000 rows with identical cells. Escaped pipe and emoji replacement followed the original row.');
  });

  const multi=('abcdefgh'.repeat(8)+'\r\n').repeat(45000);
  // The first six logical units of the third page contain one CRLF.
  const checkpoint='字'+multi,selected=multi.slice(3,2*65536+7);
  const applied='字abc山路'+multi.slice(2*65536+7);
  await exercise(multi,async({p,key,save,check,disk,history,open})=>{
    await p.evaluate(()=>flow.jump({page:0,offset:0}));
    await key.insertText('字');
    await p.evaluate(()=>streamSelection.select({page:2,offset:6},{page:0,offset:4}));
    await p.waitForFunction(()=>!!streamSelection.current?.data);
    assert.ok(await p.evaluate(expected=>streamSelection.current.data.text===expected,selected.replaceAll('\r\n','\n')));
    await save('finishLiveSave',async()=>{
      await key.insertText('山路');await disk(checkpoint);
    });
    await check(checkpoint,applied);await disk(checkpoint);
    await key.press('Meta+z');
    await p.waitForFunction(()=>!!streamSelection.current?.data);
    assert.ok(await p.evaluate(()=>streamSelection.current.span.direction==='backward'));
    await check(checkpoint,checkpoint);await history(true);await check(checkpoint,applied);
    await save('liveSavePages');await disk(applied);await open();await check(applied,applied);
    console.log('Verified a backward 3-page selection, exact mixed-width replacement and the restored range after undo.');
  });
}
