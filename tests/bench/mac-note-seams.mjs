// RILLMARK_MAC_NOTE_SEAMS_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {manuscript} from './mac-manuscript.mjs';

export async function macNoteSeams(exercise){
  const page=65536,rows=[];
  let text='\ufeff# 水位\r\n\r\n';
  const fill=n=>{
    const line='text '.repeat(47)+'\r\n\r\n';
    return line.repeat(Math.floor((n-4)/line.length))+'p'.repeat((n-4)%line.length)+'\r\n\r\n';
  };
  for(let n=1;n<=7;n++){
    const label='潮🌙'+n,key='[^'+label+']',prefix='观测'+n+' ';
    const left=prefix+key+' $x^2$ '+String.fromCharCode(96)+key+String.fromCharCode(96)+' 再次';
    const line=left+key+'。',definition=key+': **晚霞** 与河水。';
    const reference=n<=4;
    // Begin just after [, just after ^, within a Chinese glyph, within
    // a four-byte moon, or at the label, colon or text of the definition.
    const split=[0,1,2,3,7,2,Buffer.byteLength(key),Buffer.byteLength(key+': **')+1][n];
    const before=reference?left:line+'\r\n\r\n';
    text+=fill(n*page-split-Buffer.byteLength(text+before));
    assert.equal(Buffer.byteLength(text+before)+split,n*page);
    text+=line+'\r\n\r\n'+definition+'\n\n';
    rows.push({n,label,key,prefix,left,line,definition,split});
  }
  const bands=manuscript(text),base=bands.init.parts[0];
  await exercise(base,async({p,key,check,disk,save,history,open})=>{
    const select=async row=>{
      await p.evaluate(page=>flow.jump({page,offset:0},undefined,false),row.n);
      await p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&!paper.hasAttribute('data-context-pending'));
      const refs=p.locator('.flow-run p').filter({hasText:row.prefix}).locator('span.footnote-ref');
      await refs.last().waitFor();
      assert.deepEqual(await refs.allTextContents(),[row.label,row.label]);
      return refs;
    };
    const field=p.locator('textarea');
    const position=()=>field.evaluate(e=>[e.value,e.selectionStart,e.selectionEnd]);
    let next=base;await disk(base);
    for(const row of [...rows].reverse()){
      const {n,left,label,line,definition}=row;
      const refs=await select(row);
      await refs.last().hover();
      await p.waitForFunction(()=>document.querySelector('#footnote-preview')?.textContent.includes('晚霞 与河水。'));
      await refs.last().click();
      const [source,a,b]=await position();
      assert.equal(source,line);
      assert.equal(a,b);
      const local=a-left.length-2;
      assert.ok([0,1,3,4].includes(local),JSON.stringify({n,a,local,label}));
      await key.insertText('临');
      await check(base,next.replace(line,line.slice(0,a)+'临'+line.slice(a)));
      await history();await check(base,next);
      assert.deepEqual(await position(),[line,a,a]);
      const marker=p.locator('.inline-sheet sup.mac-note');
      await marker.last().click({modifiers:['Meta']});
      await p.waitForFunction(()=>document.activeElement.matches('aside.footnote'));
      const def=p.locator('aside.footnote').filter({hasText:label});
      await def.locator('strong').click();
      const at=definition.indexOf('霞');
      assert.deepEqual(await position(),[definition,at,at]);
      await key.press('Backspace');
      await check(base,next.replace(definition,definition.replace('晚霞','霞')));
      await history();await check(base,next);
      assert.deepEqual(await position(),[definition,at,at]);
      await key.insertText('🌙');
      next=next.replace(definition,definition.replace('晚霞','晚🌙霞'));
      await check(base,next);
      await key.press('Escape');
    }
    await disk(base);await save('liveSavePages');await disk(next);await check(next,next);
    await open();await disk(next);await check(next,next);
    for(const row of rows){
      const refs=await select(row);
      await refs.last().hover();
      await p.waitForFunction(()=>document.querySelector('#footnote-preview')?.textContent.includes('晚🌙霞 与河水。'));
    }
    console.log(JSON.stringify({bytes:100*2**20,finalBytes:100*2**20+Buffer.byteLength(next)-Buffer.byteLength(base),
      splitOffsets:rows.map(r=>r.split),comparisons:bands.comparisons}));
  },bands);
}
