// RILLMARK_MAC_INDEX_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';

// The three closing bytes all belong to the preceding page. The following
// dense page contains no tilde at all, even though its first LF decides
// whether subsequent text is code. Removing one tilde at the top changes
// the answer, then saving shifts the physical seam on disk.
async function splitCloser(exercise){
  const page=65536,seam=144*page;
  const start='~~~~rust\r\n',end='\r\n  ~~~';
  const line='let a = 1234;\r\nlet b = 0;\nlet c = 7;\r';
  const span=seam-start.length-end.length;
  const prefix=start+line.repeat(Math.floor(span/line.length))+' '.repeat(span%line.length)+end;
  const after='\n'+'sample\n\n'.repeat(4*page/8)+'### Bridge🌙\r\n\r\n> End';
  const original=prefix+after,edited=original.slice(1);
  assert.equal(Buffer.byteLength(prefix),seam);
  assert.ok(!after.includes('~'));
  const last=Math.floor(Buffer.byteLength(original)/page);
  await exercise(original,async({p,key,edit,history,save,disk,check,open})=>{
    const see=async code=>{
      await key.press('Escape');
      await p.evaluate(page=>flow.jump({page,offset:Infinity},undefined,false),last);
      await p.waitForFunction(code=>!flow.reading&&!pageBusy&&!paper.hasAttribute('data-context-pending')&&
        !!paper.querySelector(code?'pre code.language-rust':'h3'),code);
      assert.deepEqual(await p.evaluate(()=>[paper.querySelector('h3')?.textContent,
        !!paper.querySelector('pre code.language-rust'),!!paper.querySelector('blockquote')]),
        [code?undefined:'Bridge🌙',code,!code]);
    };
    await see(true);
    await edit(0,'~~~~rust','~~~rust');await check(original,edited);await see(false);
    await history();await check(original,original);await see(true);
    await history(true);await check(original,edited);await see(false);
    await disk(original);await save('liveSavePages');await disk(edited);
    await check(edited,edited);await open();await see(false);await disk(edited);
  });
}

export async function macIndexSeek(exercise){
  await splitCloser(exercise);
  const row='x'.repeat(1020)+'\r\n\r\n';
  const source='\ufeffPrelude🌱\r\n\r\n'+row.repeat(10240)+'### End🌙\r\n\r\n- [x] Last';
  const fenced=source.replace('Prelude🌱','~~~rust');
  const last=Math.ceil(Buffer.byteLength(source)/65536)-1;
  await exercise(source,async({p,key,edit,save,disk,check,history,open,delayRead})=>{
    const seek=()=>p.evaluate(page=>flow.jump({page,offset:Infinity},undefined,false),last);
    const reading=async code=>{
      await p.waitForFunction(code=>!flow.reading&&!pageBusy&&!paper.hasAttribute('data-context-pending')&&
        !!paper.querySelector(code?'pre code.language-rust':'h3'),code);
      const current=await p.evaluate(()=>[
        !!paper.querySelector('pre code.language-rust'),!!paper.querySelector('h3'),
        !!paper.querySelector('input[type=checkbox]'),paper.textContent.includes('End🌙')
      ]);
      assert.deepEqual(current,[code,!code,!code,true]);
    };
    await edit(0,'Prelude🌱','~~~rust');await check(source,fenced);
    await key.press('Escape');
    // A delayed reply must keep provisional text literal, including a
    // convincing heading or checkbox whose actual owner is a code block.
    await delayRead(last-1,seek,async()=>{
      await p.waitForFunction(()=>paper.hasAttribute('data-context-pending')&&paper.textContent.includes('End🌙'));
      assert.equal(await p.locator('#paper h3,#paper input[type=checkbox]').count(),0);
    },'readIndex');
    await reading(true);await disk(source);
    await history();await check(source,source);await key.press('Escape');await seek();await reading(false);
    await history(true);await check(source,fenced);await key.press('Escape');await seek();await reading(true);
    await save('liveSavePages');await disk(fenced);await check(fenced,fenced);
    await open();await seek();await reading(true);await disk(fenced);
  });
}
