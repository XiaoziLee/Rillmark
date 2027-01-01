// Explicit integration run. The standard browser suite need not compile
// Rust. First build native/examples/document_io, then run this script with
// optional [html] [adapter] [seed]. No user file or pathname enters the peer.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {browserType} from '../browser.mjs';

const [html='dist/index.html',adapter='native/target/debug/examples/document_io',input='0xCE117'] = process.argv.slice(2);
const seed=Number(input);
assert.ok(Number.isSafeInteger(seed)&&seed>=0&&seed<=0xffffffff);
let state=seed;
const pick=n=>((state=(Math.imul(state,1664525)+1013904223)>>>0)>>>8)%n;
const PAGE=65536,LIMIT=32*PAGE;
const browser=await browserType.launch();
let checks=0;
console.log('seed',seed);
async function exercise(text,run,bands){
  const host=spawn(resolve(adapter),[],{stdio:['pipe','pipe','inherit']});
  const done=once(host,'exit');
  const lines=createInterface({input:host.stdout,crlfDelay:Infinity})[Symbol.asyncIterator]();
  const p=await browser.newPage({viewport:{width:1050,height:800}});
  p.setDefaultTimeout(bands?45000:10000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  let queue=Promise.resolve(),hold,release,generation=0;
  const key=p.keyboard;
  const disk=async expected=>{
    if(bands){await bands.disk(send,expected);checks++;return}
    const result=await send({op:'check',text:expected});
    assert.deepEqual(result,{length:Buffer.byteLength(expected),firstDifference:null});
    checks++;
  };
  function send(req){
    const result=queue.then(async()=>{
      host.stdin.write(JSON.stringify(req)+'\n');
      const row=await lines.next();
      assert.ok(!row.done,'adapter closed');
      const reply=JSON.parse(row.value);
      if(reply.type==='opened')generation=reply.documentId;
      // A queued context read may reach the host after the atomic rename.
      // Match the desktop session's typed error only for obsolete reads.
      if(reply.failure==='stale document'&&req.documentId<generation&&['readIndex','readWindow','readMath','readReferences'].includes(req.op))
        return {type:({readIndex:'indexData',readWindow:'windowData',readMath:'mathData',readReferences:'referenceData'})[req.op],documentId:req.documentId,
          id:req.id,message:'旧版本读取已取消'};
      assert.equal(reply.failure,undefined,req.op+' '+reply.failure);
      return reply;
    });
    queue=result.catch(err=>errors.push(err.message));
    return result;
  }
  const open=async (req={op:'open'})=>p.evaluate(msg=>{
    window.measureOpen?.(msg);
    rillNative(msg);
  },await send(req));
  // Return source-only changes to an independent byte splicer. Do not use
  // the web download helper nor the Rust copy algorithm as its own oracle.
  async function check(base,expected){
    const data=await p.evaluate(()=>state.large?{dirty,patches:sortedPatches()}:{dirty,raw:serialized()});
    if(bands){
      bands.check(base,expected,data);assert.deepEqual(errors,[]);checks++;return;
    }
    if(data.patches){
      const bytes=Buffer.from(base),parts=[];
      let cursor=0;
      for(const {offset,next,original,text} of data.patches){
        assert.ok(cursor<=offset&&offset<=next&&next<=bytes.length);
        assert.ok(bytes.subarray(offset,next).equals(Buffer.from(original)),'stale patch original');
        parts.push(bytes.subarray(cursor,offset),Buffer.from(text));
        cursor=next;
      }
      parts.push(bytes.subarray(cursor));
      assert.ok(Buffer.concat(parts).equals(Buffer.from(expected)),'wrong paged editor bytes');
    }else assert.ok(data.raw===expected,'wrong ordinary editor bytes');
    assert.equal(data.dirty,base!==expected,'dirty flag');
    assert.deepEqual(errors,[]);
    checks++;
  }
  async function edit(page,token,replacement){
    await p.evaluate(async({page,token})=>{
      if(state.large&&!state.text.includes(token)){
        const first={page:Math.max(0,page-1),offset:0},last={page:Math.min(flow.store.total-1,page+1),offset:0};
        await flow.jump(first,last,false);
      }
      const i=state.text.indexOf(token);
      if(i<0||i!==state.text.lastIndexOf(token))throw Error('ambiguous or absent source marker at '+page);
      draw(i,i+token.length,{keepRange:true});
      const f=active.field;
      if(f!==document.activeElement||f.value.slice(f.selectionStart,f.selectionEnd)!==token)
        throw Error('selection moved before input');
    },{page,token});
    if(replacement)await key.insertText(replacement);
    else await key.press('Backspace');
  }
  async function history(redo=false){
    await key.press(redo?'Control+y':'Control+z');
    try{
      await p.waitForFunction(()=>!flow.reading&&!!active?.field&&!pageBusy);
    }catch(e){
      console.error('history wait', {seed,checks,redo,errors},await p.evaluate(()=>({
        documentId,dirty,pageBusy,reading:flow.reading,focus:document.activeElement?.nodeName,
        pages:flow.store?.pieces.map(p=>p.page),caret:state.caret,scroll:scrollPane.scrollTop,
        block:active?.block?.kind,edits:[...pageEdits.keys()],message:document.querySelector('#toast')?.textContent
      })));
      throw e;
    }
  }
  async function save(op,late){
    const held=new Promise(resolve=>hold={op,resolve});
    const gate=new Promise(resolve=>release=resolve);
    hold.gate=gate;
    await key.press('Control+s');
    let timeout;
    try{
      await Promise.race([held,new Promise((_,reject)=>{
        timeout=setTimeout(()=>reject(Error('missing '+op+' reply, '+errors.join(', '))),bands?60000:8000);
      })]);
      if(late)await late();
    }finally{
      clearTimeout(timeout);
      hold=null;release();release=null;
    }
    await p.waitForFunction(()=>!pendingSave&&!pageBusy&&!flow.reading);
    assert.deepEqual(errors,[]);
  }
  // Block an actual, uncached Rust window read. The rest of the host
  // continues processing messages, including premature save requests.
  async function delayRead(first,begin,whileHeld,op='readWindow'){
    let signal,timeout;
    const held=new Promise(resolve=>signal=resolve);
    const gate=new Promise(resolve=>release=resolve);
    hold={op,first,gate,resolve:signal};
    try{
      await begin();
      await Promise.race([held,new Promise((_,reject)=>{
        timeout=setTimeout(()=>reject(Error('missing read of page '+first)),10000);
      })]);
      await whileHeld();
    }finally{
      clearTimeout(timeout);
      hold=null;release();release=null;
    }
  }
  try{
    if(bands||process.env.RILLMARK_MAC_ORIGIN_ONLY==='1'||process.env.RILLMARK_MAC_WIDE_SELECTION_ONLY==='1'||process.env.RILLMARK_MAC_REFERENCE_SEAMS_ONLY==='1'||process.env.RILLMARK_MAC_MATH_FALLBACK_ONLY==='1'||process.env.RILLMARK_MAC_MIXED_ONLY==='1'||process.env.RILLMARK_MAC_INDEX_ONLY==='1'||process.env.RILLMARK_MAC_CHILD_ONLY==='1'||process.env.RILLMARK_MAC_COMPACT_ONLY==='1'||
       process.env.RILLMARK_MAC_ALERT_ONLY==='1'||process.env.RILLMARK_MAC_HTML_ONLY==='1'||process.env.RILLMARK_MAC_QUOTE_ONLY==='1'||process.env.RILLMARK_MAC_INLINE_ONLY==='1'||process.env.RILLMARK_MAC_REPEAT_ONLY==='1'||process.env.RILLMARK_MAC_END_BLOCKS_ONLY==='1'||process.env.RILLMARK_MAC_COMMIT_ONLY==='1'||process.env.RILLMARK_MAC_VISUAL_ONLY==='1'||process.env.RILLMARK_MAC_WORD_ONLY==='1'||process.env.RILLMARK_MAC_TAIL_ONLY==='1'||process.env.RILLMARK_MAC_PARAGRAPHS_ONLY==='1'||process.env.RILLMARK_MAC_FORMULA_ONLY==='1'||
       process.env.RILLMARK_MAC_KEYS_ONLY==='1'||process.env.RILLMARK_MAC_TASKS_ONLY==='1'||
       process.env.RILLMARK_MAC_STYLE_ONLY==='1'||process.env.RILLMARK_MAC_TAGS_ONLY==='1'||
       process.env.RILLMARK_MAC_TOKENS_ONLY==='1'||process.env.RILLMARK_MAC_GRID_ONLY==='1'||
       process.env.RILLMARK_MAC_GRID_SEAMS_ONLY==='1')
      await p.addInitScript(()=>{window.__rillMac=true});
    await p.exposeFunction('io',async m=>{
      const reply=await send(m);
      if(m.op===hold?.op&&(hold.first===undefined||hold.first===m.first)){hold.resolve();await hold.gate}
      return reply;
    });
    if(bands?.measureOpen)await p.addInitScript(bands.measureOpen);
    await p.addInitScript(()=>{
      window.ipc={postMessage:raw=>{
        const m=JSON.parse(raw);
        window.measureRead?.(m);
        if((window.checkBatches&&m.op==='checkDisk')||['readWindow','readIndex','readMath','readReferences','save','savePages','liveSavePages','finishLiveSave','abortLiveSave'].includes(m.op))
          io(m).then(reply=>rillNative(reply)).catch(err=>{throw err});
      }};
    });
    await p.goto(pathToFileURL(resolve(html)).href);
    await p.waitForSelector('body[data-ready]');
    await open(bands?bands.init:{op:'init',text});
    await run({p,open,key,edit,save,disk,check,history,delayRead});
    assert.deepEqual(errors,[]);
  }finally{
    release?.();
    await p.close();
    await queue;
    host.stdin.end();
    assert.deepEqual(await done,[0,null]);
  }
}
function filler(n){
  const row='x'.repeat(508)+'\r\n\r\n';
  return row.repeat(Math.floor(n/512))+'x'.repeat(n%512);
}

async function slowSelection(){
  const source=Array.from({length:51},(_,i)=>('P'+String(i).padStart(2,'0')+'_').padEnd(510,'x')+'\r\n')
    .map(row=>row.repeat(128)).join('')+'末🌿\r尾';
  const from=16*PAGE+5,to=22*PAGE+7,typed='ABC书🌿';
  const edited=source.slice(0,from)+typed+source.slice(to);
  await exercise(source,async({p,open,key,disk,check,delayRead})=>{
    await p.waitForFunction(()=>!pageBusy&&!flow.reading&&state.large);
    await delayRead(16,()=>p.evaluate(()=>{
      streamSelection.select({page:22,offset:7},{page:16,offset:5});
    }),async()=>{
      await key.type('ABC');
      await key.insertText('书🌿');
      await key.press('Control+s');
      if(process.env.RILLMARK_TEST_NAVIGATION==='1'){
        for(const command of ['Control+/','ArrowRight','Control+f']){
          await key.press(command);
          assert.ok(await p.evaluate(()=>streamInput.pending&&!state.raw&&!dirty&&
            document.activeElement.id==='stream-selection'),command);
        }
        await p.locator('#view').click();
        await p.locator('#readonly-mode').click();
        assert.ok(await p.evaluate(()=>streamInput.pending&&!state.readOnly&&
          document.activeElement.id==='stream-selection'),'read only');
      }
      await disk(source);
      assert.ok(await p.evaluate(()=>!pendingSave),'no save should start before the selection is ready');
    });
    try{
      await p.waitForFunction(()=>documentId>1&&!pageBusy&&!flow.reading&&!pendingSave&&!dirty);
    }catch(error){
      console.error('deferred save',await p.evaluate(()=>({documentId,dirty,pending:!!pendingSave,
        current:!!streamSelection.current,focused:document.activeElement?.tagName,
        message:document.querySelector('#toast')?.textContent})));
      throw error;
    }
    await disk(edited);await check(edited,edited);
    await key.press('Control+z');
    // A cross-save undo restores the old bytes on the new page layout.
    await p.waitForFunction(()=>dirty&&!pageBusy&&!flow.reading&&!!streamSelection.current?.data);
    assert.equal(await p.evaluate(()=>streamSelection.current.span.direction),'backward');
    assert.ok(await p.evaluate(text=>streamSelection.current.data.text===text,
      source.slice(from,to).replaceAll('\r\n','\n')));
    await check(edited,source);await disk(edited);
    await key.press('Control+Shift+z');
    await p.waitForFunction(()=>!dirty&&!pageBusy&&!flow.reading&&!streamSelection.current);
    await check(edited,edited);
    await open();
    await disk(edited);await check(edited,edited);
  });
}
try{
  if(process.env.RILLMARK_MAC_WIDE_SELECTION_ONLY==='1'){
    const {wideSelection}=await import('./mac-wide-selection.mjs');
    await wideSelection(exercise);
    console.log(checks,'Mac offscreen anchor checks passed after scroll, edit, history, save and reopening');
  }else if(process.env.RILLMARK_MAC_REFERENCE_SEAMS_ONLY==='1'){
    const {macReferenceSeams}=await import('./mac-reference-seams.mjs');
    await macReferenceSeams(exercise);
    console.log(checks,'Mac references across Rust checkpoints retained edits, history and saved bytes');
  }else if(process.env.RILLMARK_MAC_REFERENCES_ONLY==='1'){
    const {macDistantReferences}=await import('./mac-distant-references.mjs');
    await macDistantReferences(exercise);
    console.log(checks,'Mac distant links, glyphs, scroll edits, history, delayed save and disk comparisons passed');
  }else if(process.env.RILLMARK_MAC_MATH_FALLBACK_ONLY==='1'){
    const {macMathFallback}=await import('./mac-math-fallback.mjs');
    await macMathFallback(exercise);
    console.log(checks,'Mac dense and sparse formulas, forward and backward references, history and disk checks passed');
  }else if(process.env.RILLMARK_MAC_CODE_SEAMS_ONLY==='1'){
    const {macCodeSeams}=await import('./mac-code-seams.mjs');
    await macCodeSeams(exercise);
    console.log(checks,'Mac code edits at seven 64 KiB boundaries survived undo, save and reopen');
  }else if(process.env.RILLMARK_MAC_TITLE_SEAMS_ONLY==='1'){
    const {macTitleSeams}=await import('./mac-title-seams.mjs');
    await macTitleSeams(exercise);
    console.log(checks,'Mac title edits, joins and level changes at seven 64 KiB boundaries survived undo and reopen');
  }else if(process.env.RILLMARK_MAC_NOTE_SEAMS_ONLY==='1'){
    const {macNoteSeams}=await import('./mac-note-seams.mjs');
    await macNoteSeams(exercise);
    console.log(checks,'Mac citations and definitions spanning seven file boundaries kept their text and exact Unicode offsets');
  }else if(process.env.RILLMARK_MAC_PICTURE_SEAMS_ONLY==='1'){
    const {macPictureSeams}=await import('./mac-picture-seams.mjs');
    await macPictureSeams(exercise);
    console.log(checks,'Mac captions across seven read boundaries retained their exact image and paragraph bytes');
  }else if(process.env.RILLMARK_MAC_PICTURES_ONLY==='1'){
    const {macImageScroll}=await import('./mac-image-scroll.mjs');
    await macImageScroll(exercise);
    console.log(checks,'Mac repeated pictures, caption edits, wheel movement, history and complete disk comparisons passed');
  }else if(process.env.RILLMARK_MAC_EQUATION_LINE_ONLY==='1'){
    const {macEquationLine}=await import('./mac-equation-line.mjs');
    await macEquationLine(exercise);
    console.log(checks,process.env.RILLMARK_EQUATION_SEAMS==='1'?
      'Mac cross-page formula clicks, deletions, undo, disk saves and rereading passed':
      'Mac repeated inline equations, wheel edits, history, pending save and full disk checks passed');
  }else if(process.env.RILLMARK_MAC_LATE_TEXT_ONLY==='1'){
    const {macLateText}=await import('./mac-late-text.mjs');
    await macLateText(exercise);
    console.log(checks,'Mac early typing, delayed context, pending save, history and full disk checks passed');
  }else if(process.env.RILLMARK_MAC_EQUATIONS_ONLY==='1'){
    const {macEquationSeek}=await import('./mac-equation-seek.mjs');
    await macEquationSeek(exercise);
    console.log(checks,'Mac formula numbers, macros, seam ownership, live selection and disk checks passed');
  }else if(process.env.RILLMARK_MAC_INDEX_ONLY==='1'){
    const {macIndexSeek}=await import('./mac-index-seek.mjs');
    await macIndexSeek(exercise);
    console.log(checks,'Mac unsaved fences, undo, redo and reopened Markdown agree at the far end');
  }else if(process.env.RILLMARK_MAC_GIB_DRAG_ONLY==='1'){
    const {macGiBDrag}=await import('./mac-gib-drag.mjs');
    await macGiBDrag(exercise);
    console.log(checks,'Mac GiB page-spanning drag edits, deletion, undo, IME, delayed saves and byte comparisons passed');
  }else if(process.env.RILLMARK_MAC_ORIGIN_ONLY==='1'){
    const {listOriginSave}=await import('./mac-list-origin-save.mjs');
    await listOriginSave(exercise);
    console.log(checks,'Mac list origins, delayed saves, undo, redo and byte-exact disk checks passed');
  }else if(process.env.RILLMARK_MAC_GIB_FRACTIONS_ONLY==='1'){
    const {macGiBFractions}=await import('./mac-gib-fractions.mjs');
    await macGiBFractions(exercise);
    console.log(checks,'Mac GiB fractions, repeat clicks, deletion, undo, two saves and reading geometry passed');
  }else if(process.env.RILLMARK_MAC_GIB_GROUPS_ONLY==='1'){
    const {macGiBGroups}=await import('./mac-gib-groups.mjs');
    await macGiBGroups(exercise);
    console.log(checks,'Mac GiB equation and script groups, deletion, undo, delayed saves and disk comparisons passed');
  }else if(process.env.RILLMARK_MAC_GIB_PASTE_ONLY==='1'){
    const {macGiBPaste}=await import('./mac-gib-paste.mjs');
    await macGiBPaste(exercise);
    console.log(checks,'Mac GiB paste, delete, undo, late paste, double save and disk comparisons passed');
  }else if(process.env.RILLMARK_MAC_GIB_QUOTE_JOINS_ONLY==='1'){
    const {macGiBQuoteJoins}=await import('./mac-gib-quote-joins.mjs');
    await macGiBQuoteJoins(exercise);
    console.log(checks,'Mac GiB quote joins, soft breaks, titles, numbered siblings, delayed saves and full disk checks passed');
  }else if(process.env.RILLMARK_MAC_GIB_QUOTES_ONLY==='1'){
    const {macGiBQuotes}=await import('./mac-gib-lists.mjs');
    await macGiBQuotes(exercise);
    console.log(checks,'Mac GiB quote scroll, deletion, history, delayed save and full disk comparisons passed');
  }else if(process.env.RILLMARK_MAC_GIB_LISTS_ONLY==='1'){
    const {macGiBLists}=await import('./mac-gib-lists.mjs');
    await macGiBLists(exercise);
    console.log(checks,'Mac GiB list ordinals, edits after scrolling, undo, delayed saves and full disk comparisons passed');
  }else if(process.env.RILLMARK_MAC_GIB_PROGRAM_ONLY==='1'){
    const {macGiBProgram}=await import('./mac-gib-program.mjs');
    await macGiBProgram(exercise);
    console.log(checks,'Mac long code checks across virtual sections, late input, save and byte-exact reopen passed');
  }else if(process.env.RILLMARK_MAC_GIB_CODE_ONLY==='1'){
    const {macGiBCode}=await import('./mac-gib-code.mjs');
    await macGiBCode(exercise);
    console.log(checks,'Mac code wheel edits, delayed saves, undo and full-file comparisons passed');
  }else if(process.env.RILLMARK_MAC_GIB_AWAY_ONLY==='1'){
    const {macGiBAway}=await import('./mac-gib-away.mjs');
    await macGiBAway(exercise);
    console.log(checks,'Mac offscreen edits after GiB wheel scrolls, live save, undo and byte checks passed');
  }else if(process.env.RILLMARK_MAC_GIB_WRITING_ONLY==='1'){
    const {macGiBWriting}=await import('./mac-gib-writing.mjs');
    await macGiBWriting(exercise);
    console.log(checks,'Mac GiB typing, live blocks, math deletion, history, overlapping saves and disk checks passed');
  }else if(process.env.RILLMARK_MAC_GIB_TITLES_ONLY==='1'){
    const {macGiBTitles}=await import('./mac-gib-titles.mjs');
    await macGiBTitles(exercise);
    console.log(checks,'Mac GiB title edits, join, delete, undo, overlapping saves and byte comparisons passed');
  }else if(process.env.RILLMARK_MAC_GIB_NOTES_ONLY==='1'){
    const {macGiBNotes}=await import('./mac-gib-notes.mjs');
    await macGiBNotes(exercise);
    console.log(checks,'Mac GiB note edits, delete, history, concurrent formula input and byte comparisons passed');
  }else if(process.env.RILLMARK_MAC_GIB_PICTURES_ONLY==='1'){
    const {macGiBPictures}=await import('./mac-gib-pictures.mjs');
    await macGiBPictures(exercise);
    console.log(checks,'Mac GiB picture edits, tag deletion, formula replacement, late path input, undo and disk checks passed');
  }else if(process.env.RILLMARK_MAC_GIB_THUMB_ONLY==='1'){
    const {macGiBThumb}=await import('./mac-gib-thumb.mjs');
    await macGiBThumb(exercise);
    console.log(checks,'Mac GiB scroll thumb round trips, table selection, edits, undo and byte checks passed');
  }else if(process.env.RILLMARK_MAC_GIB_GRID_AWAY_ONLY==='1'){
    const {macGiBGridAway}=await import('./mac-gib-grid-away.mjs');
    await macGiBGridAway(exercise);
    console.log(checks,'Mac offscreen GiB table edits, reading anchor, saves, undo and byte checks passed');
  }else if(process.env.RILLMARK_MAC_GIB_GRID_ONLY==='1'){
    const {macGiBGrid}=await import('./mac-gib-grid.mjs');
    await macGiBGrid(exercise);
    console.log(checks,'Mac GiB grid edits, equations, late input, history and byte comparisons passed');
  }else if(process.env.RILLMARK_MAC_GIB_READ_INPUT_ONLY==='1'){
    const {macGiBReadInput}=await import('./mac-gib-read-input.mjs');
    await macGiBReadInput(exercise);
    console.log(checks,'Mac GiB edits after a pending disk jump, deferred save, undo, redo and reopening passed');
  }else if(process.env.RILLMARK_MAC_GIB_ONLY==='1'){
    const {macGiBScroll}=await import('./mac-gib-scroll.mjs');
    await macGiBScroll(exercise);
    console.log(checks,'Mac GiB wheel edits, history, delayed save and full byte comparisons passed');
  }else if(process.env.RILLMARK_MAC_MIXED_ONLY==='1'){
    const {macMixedScroll}=await import('./mac-mixed-scroll.mjs');
    await macMixedScroll(exercise);
    console.log(checks,'Mac mixed lists, years, late deletion, saved bytes and child numbering on reopen passed');
  }else if(process.env.RILLMARK_MAC_CHILD_ONLY==='1'){
    const {macChildScroll}=await import('./mac-child-scroll.mjs');
    await macChildScroll(exercise);
    console.log(checks,'Mac nested task and numbered list returns, late deletion, history, save and reopen passed after scrolling');
  }else if(process.env.RILLMARK_MAC_COMPACT_ONLY==='1'){
    const {macCompactScroll}=await import('./mac-compact-scroll.mjs');
    await macCompactScroll(exercise);
    console.log(checks,'Mac compact list edits, literal marker, undo, delayed save and reopen passed after scrolling');
  }else if(process.env.RILLMARK_MAC_ALERT_ONLY==='1'){
    const {macAlertScroll}=await import('./mac-alert-scroll.mjs');
    await macAlertScroll(exercise);
    console.log(checks,'Mac alert input, edits, late deletion, undo, save and reopen passed after scrolling');
  }else if(process.env.RILLMARK_MAC_HTML_ONLY==='1'){
    const {macHTMLScroll}=await import('./mac-html-scroll.mjs');
    await macHTMLScroll(exercise);
    console.log(checks,'Mac HTML blocks, pictures, math, delete, undo, redo, save and reopen passed after scrolling');
  }else if(process.env.RILLMARK_MAC_QUOTE_ONLY==='1'){
    const {macQuoteScroll}=await import('./mac-quote-scroll.mjs');
    await macQuoteScroll(exercise);
    console.log(checks,'Mac quote headings, tasks, joins, undo, redo, save and reopen passed after scrolling');
  }else if(process.env.RILLMARK_MAC_GRID_SEAMS_ONLY==='1'){
    const {macGridSeams}=await import('./mac-grid-seams.mjs');
    await macGridSeams(exercise);
    console.log(checks,'Mac table seam checks with native page reads, history, live saves and reopen passed');
  }else if(process.env.RILLMARK_MAC_GRID_ONLY==='1'){
    const {macGridScroll}=await import('./mac-grid-scroll.mjs');
    await macGridScroll(exercise);
    console.log(checks,'Mac grid wheel, arrows, edit, delete, history and byte comparisons passed');
  }else if(process.env.RILLMARK_MAC_TOKENS_ONLY==='1'){
    const {macTokenScroll}=await import('./mac-token-scroll.mjs');
    await macTokenScroll(exercise);
    console.log(checks,'Mac repeated derivatives, literal backticks, emoji completion and late save passed');
  }else if(process.env.RILLMARK_MAC_INLINE_ONLY==='1'){
    const {macInlineScroll}=await import('./mac-inline-scroll.mjs');
    await macInlineScroll(exercise);
    console.log(checks,'Mac wheel, inline denominator click, replace, delete, undo, redo, save and reopen passed');
  }else if(process.env.RILLMARK_MAC_REPEAT_ONLY==='1'){
    const {macRepeat}=await import('./mac-repeat.mjs');
    await macRepeat(exercise);
    console.log(checks,'Mac repeated save, late input, undo, redo and disk comparisons passed');
  }else if(process.env.RILLMARK_MAC_END_BLOCKS_ONLY==='1'){
    const {macEndBlocks}=await import('./mac-end-blocks.mjs');
    await macEndBlocks(exercise);
    console.log(checks,'Mac verified first jumps, Unicode edits, undo, disk and reopen at code, math and table edges');
  }else if(process.env.RILLMARK_MAC_COMMIT_ONLY==='1'){
    const {macCommit}=await import('./mac-commit.mjs');
    await macCommit(exercise);
    console.log(checks,'Mac final commit, renewed typing, saved generations, undo, redo and complete disk comparisons passed');
  }else if(process.env.RILLMARK_MAC_VISUAL_ONLY==='1'){
    const {macVisualScroll}=await import('./mac-visual-scroll.mjs');
    await macVisualScroll(exercise);
    console.log(checks,'Mac wheel, vertical formula entry, repeated link text, delayed delete, undo, redo and disk checks passed');
  }else if(process.env.RILLMARK_MAC_WORD_ONLY==='1'){
    const {macBoundary}=await import('./mac-boundary.mjs');
    await macBoundary(exercise);
    console.log(checks,'Mac delayed word selection, interruption, two-page delete, history and saved bytes passed');
  }else if(process.env.RILLMARK_MAC_TAIL_ONLY==='1'){
    const {macTail}=await import('./mac-tail.mjs');
    await macTail(exercise);
    console.log(checks,'Mac last paragraph, pointer, undo and full disk checks passed');
  }else if(process.env.RILLMARK_MAC_STYLE_ONLY==='1'){
    const {macStyleScroll}=await import('./mac-style-scroll.mjs');
    await macStyleScroll(exercise);
    console.log(checks,'Mac wheel, word formatting, link, late delete, undo/redo and whole-file comparisons passed');
  }else if(process.env.RILLMARK_MAC_TASKS_ONLY==='1'){
    const {macTaskScroll}=await import('./mac-task-scroll.mjs');
    await macTaskScroll(exercise);
    console.log(checks,'Mac wheel, heading level, task continuation, indent, delete during save and full disk comparisons passed');
  }else if(process.env.RILLMARK_MAC_KEYS_ONLY==='1'){
    const {macKeyScroll}=await import('./mac-key-scroll.mjs');
    await macKeyScroll(exercise);
    console.log(checks,'Mac wheel, return to word, typing, delete, save, undo, redo and reopen passed');
  }else if(process.env.RILLMARK_MAC_FORMULA_ONLY==='1'){
    const {macFormulaScroll}=await import('./mac-formula-scroll.mjs');
    await macFormulaScroll(exercise);
    console.log(checks,'Mac wheel, formula preview, deletion, selection, undo, redo and disk comparisons passed');
  }else if(process.env.RILLMARK_MAC_PARAGRAPHS_ONLY==='1'){
    const {macParagraphScroll}=await import('./mac-paragraph-scroll.mjs');
    await macParagraphScroll(exercise);
    console.log(checks,'Mac wheel, heading, list, quote, live save, undo, redo and whole-file comparisons passed');
  }else if(process.env.RILLMARK_WORD_ONLY==='1'){
    const {wordSave}=await import('./stream-word.mjs');
    await wordSave(exercise);
    console.log(checks,'queued word deletes, save during input, undo, redo and file reopen passed');
  }else if(process.env.RILLMARK_GRID_SAVE_ONLY==='1'){
    const {gridSave}=await import('./stream-grid-save.mjs');
    await gridSave(exercise);
    console.log(checks,'rectangular paste during save, late undo, redo and exact disk comparisons passed');
  }else if(process.env.RILLMARK_SEAM_ONLY==='1'){
    const {redoSeam}=await import('./stream-redo-seam.mjs');
    await redoSeam(exercise);
    console.log(checks,'redo caret, cross-page insertion and byte comparisons passed');
  }else if(process.env.RILLMARK_DELETE_ONLY==='1'){
    const {deleteSave}=await import('./stream-delete.mjs');
    await deleteSave(exercise);
    console.log(checks,'queued deletes, joined emoji, cross-save undo and exact disk comparisons passed');
  }else if(process.env.RILLMARK_LINES_ONLY==='1'){
    const {sourceLinesSave}=await import('./source-lines.mjs');
    await sourceLinesSave(exercise);
    console.log(checks,'source line numbers, undo across saves and exact disk comparisons passed');
  }else if(process.env.RILLMARK_IMAGE_HEADER_ONLY==='1'){
    const {imageHeaderSave}=await import('./stream-image-header.mjs');
    await imageHeaderSave(exercise);
    console.log(checks,'distant header, live save, follow-up input, undo and exact disk comparisons passed');
  }else if(process.env.RILLMARK_STABLE_ONLY==='1'){
    const {stableHistory}=await import('./stable-history.mjs');
    await stableHistory(exercise);
    console.log(checks,'wide replacement, cross-save history, typing and byte comparisons passed');
  }else if(process.env.RILLMARK_DISK_ONLY==='1'){
    const {diskBatches}=await import('./disk-batches.mjs');
    await diskBatches(exercise);
    console.log(checks,'whole-file checks across batched disk comparisons passed');
  }else if(process.env.RILLMARK_HEADING_ONLY==='1'){
    const {headingSave}=await import('./stream-heading.mjs');
    await headingSave(exercise);
    console.log(checks,'heading history, save, reopen and exact disk comparisons passed');
  }else if(process.env.RILLMARK_MAC_TAGS_ONLY==='1'){
    const {inlineSave}=await import('./stream-inline.mjs');
    await inlineSave(exercise,true);
    console.log(checks,'Mac cross-page tags, history, saved selections and disk comparisons passed');
  }else if(process.env.RILLMARK_INLINE_ONLY==='1'){
    const {inlineSave}=await import('./stream-inline.mjs');
    await inlineSave(exercise);
    console.log(checks,'inline formatting history and exact disk comparisons passed');
  }else if(process.env.RILLMARK_REPEAT_ONLY==='1'){
    const {repeatSave}=await import('./stream-repeat.mjs');
    await repeatSave(exercise);
    console.log(checks,'repeated line, retry, caret, undo, redo and exact disk comparisons passed');
  }else if(process.env.RILLMARK_REPLAY_ONLY==='1'){
    const {delayedReplay}=await import('./stream-history-delay.mjs');
    await delayedReplay(exercise);
    console.log(checks,'cold undo and redo, typing, stale read and saved generations passed');
  }else if(process.env.RILLMARK_WHEEL_ONLY==='1'){
    const {wheelSave}=await import('./wheel-save.mjs');
    await wheelSave(exercise);
    console.log(checks,'wheel edit, render, history, reopen and whole-file checks passed');
  }else{
    await slowSelection();
    if(process.env.RILLMARK_SELECTION_ONLY==='1'){
      console.log(checks,'delayed selection, queued save and whole-file checks passed');
    }else await randomHistory();
  }
}finally{await browser.close()}

async function randomHistory(){
  // One byte below -> exactly 2 MiB -> above -> below. Ordinary saves can
  // race new typing. A paged save shrinking to this limit has to lock.
  const prefix='\ufeffK\r\n\r\n';
  const initial=prefix+filler(LIMIT-1-Buffer.byteLength(prefix));
  const at=initial.replace('K','Aa'),above=initial.replace('K','乙🪐');
  await exercise(initial,async({p,open,edit,save,disk,check,history})=>{
    await edit(0,'K','Aa');
    await check(initial,at);
    await save('save',async()=>{
      await disk(at);
      await edit(0,'Aa','乙🪐');
    });
    await check(at,above);
    await history();await check(at,at);
    await history(true);await check(at,above);
    await save('save');
    await disk(above);
    await open();
    assert.ok(await p.evaluate(()=>state.large));
    await edit(0,'乙🪐','K');
    await check(above,initial);
    await history();await check(above,above);
    await history(true);await check(above,initial);
    await save('savePages',async()=>assert.ok(await p.evaluate(()=>pageBusy&&paper.inert)));
    await disk(initial);await check(initial,initial);
    await open();
    assert.ok(await p.evaluate(()=>!state.large));
  });

  // Save an undone revision, then recover both forward actions without
  // altering the disk. A new branch taken during the next save must
  // invalidate a previously queued redo, even when the branch is undone.
  const stem='\ufeff段首\r\n\r\n'+'x'.repeat(PAGE-18);
  const past=stem+'起始🐟标记\r\n\r\n'+'正文\r\n\n'.repeat(310000)+'末尾标记\r\n';
  const checkpoint=past.replace('起始🐟标记','快照🌿段落');
  const future=checkpoint.replace('快照🌿段落','下一次👩🏽‍💻改动');
  const final=future.replace('末尾标记','尾段🌕');
  await exercise(past,async({edit,check,history,save,disk,open})=>{
    await edit(0,'起始🐟标记','快照🌿段落');
    await edit(0,'快照🌿段落','下一次👩🏽‍💻改动');
    const last=Math.floor((Buffer.byteLength(past)-1)/PAGE);
    await edit(last,'末尾标记','尾段🌕');
    await history();await check(past,future);
    await history();await check(past,checkpoint);
    await save('liveSavePages');
    await disk(checkpoint);
    await history();await check(checkpoint,past);
    await history(true);await check(checkpoint,checkpoint);
    await history(true);await check(checkpoint,future);
    await history(true);await check(checkpoint,final);
    await disk(checkpoint);
    await history();await check(checkpoint,future);
    await save('liveSavePages',async()=>{
      await edit(last,'末尾标记','另一个分支');
      await history();await check(checkpoint,future);
    });
    await history(true);await check(future,future);
    await disk(future);await open();await check(future,future);
  });

  // Markers span anchors inside CJK scalars and emoji modifiers. An ASCII
  // marker on each side keeps accidental matches out of the reference model.
  const tokens=['👩🏽‍💻','e\u0301','🌕','中文','👨‍👩‍👧‍👦','🇨🇳','标点，。'];
  const pages=[1,2,3,7,8,16,20,30,31,32,33,39,40];
  const markers=new Map();
  let source='\ufeff首段\r\n\r单\n首行\r\n\r\n';
  for(const page of pages){
    const label='M'+page+'_',token=tokens[pick(tokens.length)];
    const target=page*PAGE-label.length-1-pick(Buffer.byteLength(token)-1);
    const marker=label+token+'_N';
    const blank=target-Buffer.byteLength(source)-4;
    source+=filler(blank)+'\r\n\r\n'+marker+'\r\n\r\n';
    markers.set(page,marker);
  }
  source+=filler(PAGE)+'\r\n尾段\r\n';
  await exercise(source,async({p,open,edit,save,disk,check,history})=>{
    let base=source,model=source,count=0;
    const caret=async marker=>{
      // A committed page split may put the marker prefix outside the I/O
      // window. Compare absolute UTF-16 offsets, including earlier edits.
      const point=await p.evaluate(()=>{
        const f=active?.field;
        if(!f||f.selectionStart!==f.selectionEnd)return null;
        const first=flow.store.pieces[0].entry;
        let delta=0;
        for(const patch of pageEdits.values())if(patch.page<first.page)
          delta+=pagePlain(patch.text,patch.page).length-pagePlain(patch.original,patch.page).length;
        return {offset:first.offset,delta,local:active.start+f.selectionStart,focus:f===document.activeElement};
      });
      assert.ok(point,'missing caret after '+marker);
      const units=s=>s.replace(/^\ufeff/,'').replace(/\r\n?/g,'\n').length;
      const expected=units(model.slice(0,model.indexOf(marker)+marker.length));
      const actual=units(Buffer.from(base).subarray(0,point.offset).toString())+point.delta+point.local;
      assert.equal(actual,expected,marker+' '+JSON.stringify(point));
      assert.ok(point.focus,'lost focus after '+marker);
    };
    const replace=async page=>{
      const token=markers.get(page);
      const replacement='R'+(++count)+'_'+tokens[pick(tokens.length)]+'_S';
      await edit(page,token,replacement);
      model=model.replace(token,replacement);
      await caret(replacement);
      markers.set(page,replacement);
      await check(base,model);
    };
    for(let round=0;round<3;round++){
      const initialGeneration=model;
      const first=pages[pick(pages.length)],last=pages[pick(pages.length)];
      await replace(first);
      const previous=model,prior=markers.get(last);
      await replace(last);
      await history();await check(base,previous);
      await history(true);await check(base,model);
      const snapshot=model;
      await save('liveSavePages',async()=>{
        await disk(base);
        if(round===1){
          // Undo the last submitted edit during the native copy, then
          // replace it by a different edit. Redo must be invalidated.
          await history();await check(base,previous);
          model=previous;
          markers.set(last,prior);
        }
        await replace(first);
        await replace(pages[pick(pages.length)]);
        await replace(last);
      });
      base=snapshot;
      await caret(markers.get(last));
      await disk(base);
      await check(base,model);
      await history();await check(base,base);
      if(await p.evaluate(()=>fileInfo.liveUndo)){
        // Two independent actions submitted before the late edits survive
        // the physical rewrite, even when a marker crossed a UTF-8 seam.
        await history();await check(base,previous);
        await history();await check(base,initialGeneration);
        await disk(base);
        await history(true);await check(base,previous);
        await history(true);await check(base,base);
      }
      await history(true);await check(base,model);
      await caret(markers.get(last));
      await save('liveSavePages');
      base=model;
      await caret(markers.get(last));
      await disk(base);await check(base,model);
      await open();
      await disk(base);
    }
  });
  console.log(checks,'history, dirty state, saved generation and whole-file checks passed');
}
