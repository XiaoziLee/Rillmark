// RILLMARK_MAC_TITLE_SEAMS_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {manuscript} from './mac-manuscript.mjs';

export async function macTitleSeams(exercise){
  const page=65536,rows=[];
  let text='\ufeff# River\r\n\r\n';
  const fill=n=>{
    const line='river '.repeat(37)+'\r\n\r\n';
    return line.repeat(Math.floor((n-4)/line.length))+'r'.repeat((n-4)%line.length)+'\r\n\r\n';
  };
  for(let n=1;n<=7;n++){
    const title='河🌙'+n+' **晚霞**',head=n<6?'':'### ',end=n<6?'\r\n'+(n%2?'====':'----'):' ###';
    const full=head+title+end,bytes=Buffer.byteLength(head+title);
    const split=[0,1,4,bytes+1,bytes+2,bytes+4,2,bytes+3][n];
    text+=fill(n*page-split-Buffer.byteLength(text));
    assert.equal(Buffer.byteLength(text)+split,n*page);
    text+=full+'\n\n尾'+n+'\r\n\r\n';
    rows.push({n,title,head,end,full,split,tag:n<6?(n%2?'h1':'h2'):'h3'});
  }
  const bands=manuscript(text),base=bands.init.parts[0];
  await exercise(base,async({p,key,check,disk,save,history,open})=>{
    const locate=async row=>{
      await p.evaluate(page=>flow.jump({page,offset:0},undefined,false),row.n);
      await p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&!paper.hasAttribute('data-context-pending'));
      const match=p.locator('.flow-run '+row.tag).filter({hasText:'河🌙'+row.n});
      await match.waitFor();
      return match;
    };
    const field=p.locator('textarea');
    const position=()=>field.evaluate(f=>[f.value,f.selectionStart,f.selectionEnd]);
    let next=base;
    await disk(base);
    for(const row of [...rows].reverse()){
      const {n,full,head,title,end}=row;
      const h=await locate(row);
      await h.locator('strong').click();await key.press('Meta+ArrowRight');
      const caret=head.length+title.length;
      const before=[full.replace('\r\n','\n'),caret,caret];
      assert.deepEqual(await position(),before);
      await key.press('Delete');
      await check(base,next.replace(full+'\n\n尾'+n,head+title+'尾'+n+end));
      await history();await check(base,next);
      assert.deepEqual(await position(),before);
      await key.press('Meta+4');
      await check(base,next.replace(full,'#### '+title+(head?end:'')));
      await history();await check(base,next);
      assert.deepEqual(await position(),before);
      await key.insertText('潮');
      next=next.replace(full,head+title+'潮'+end);
      await check(base,next);await key.press('Escape');
    }
    await disk(base);await save('liveSavePages');await disk(next);await check(next,next);
    await open();await check(next,next);await disk(next);
    for(const row of rows){
      const match=await locate(row);
      assert.equal(await match.textContent(),row.title.replaceAll('**','')+'潮');
    }
    console.log(JSON.stringify({bytes:100*2**20,finalBytes:100*2**20+Buffer.byteLength(next)-Buffer.byteLength(base),
      splitOffsets:rows.map(r=>r.split),comparisons:bands.comparisons}));
  },bands);
}
