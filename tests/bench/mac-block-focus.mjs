// RILLMARK_ENGINE=webkit node tests/bench/mac-block-focus.mjs [--edit] [--mixed] [before.app] [after.app]
// Time the interval from click dispatch to native textarea focus. Also
// count removed sections and wait for two frames as a paint opportunity.
import {browserType} from '../browser.mjs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

// With --edit, append to each block before clicking the next one.
const edit=process.argv.includes('--edit');
const mixed=process.argv.includes('--mixed');
const html=process.argv.slice(2).filter(p=>p!=='--edit'&&p!=='--mixed');
if(!html.length)html.push('dist/index.html');
// Compare the exact standalone page shipped inside each Rillmark build.
function pageFile(path,directory,index){
  if(!path.endsWith('.app'))return path;
  const bytes=readFileSync(join(path,'Contents/MacOS/Rillmark'));
  const begin='<!doctype html>\n<html lang="zh-CN">\n<meta charset="utf-8">';
  const end='</script>\n</html>\n';
  const start=bytes.indexOf(begin),stop=bytes.indexOf(end,start);
  assert.ok(start>=0&&bytes.lastIndexOf(begin)===start&&stop>start,'Expected one offline Rillmark editor');
  const page=bytes.subarray(start,stop+end.length);
  assert.ok(page.includes('<title>Rillmark</title>')&&page.includes('name="application-version"'));
  const file=join(directory,'editor-'+index+'.html');
  writeFileSync(file,page,{flag:'wx'});
  return file;
}
const browser=await browserType.launch();
const kinds=['heading','quote','list','paragraph'];
const median=values=>values.slice().sort((a,b)=>a-b)[Math.floor(values.length/2)];
async function measure(path,count){
  const page=await browser.newPage({viewport:{width:1040,height:900}});
  page.setDefaultTimeout(15000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await page.goto(pathToFileURL(path).href);
  await page.waitForSelector('body[data-ready]');
  const version=await page.locator('meta[name=application-version]').getAttribute('content');
  await page.evaluate(({count,mixed})=>{
    const text=Array.from({length:count/4},(_,i)=>mixed&&i%4===3?[
      '$$\ny=\\sqrt{x+'+i+'}\n$$','Ratio $\\frac{a}{b}$',
      '| Place | Depth |\n| --- | --- |\n| River | '+i+' |','\x60\x60\x60js\nlet x = '+i+';\n\x60\x60\x60'
    ].join('\n\n'):[
      '### River '+i,'> Depth **'+i+'** metres','- Water level '+i+'\n- Current','Bank '+i+' 🌙'
    ].join('\n\n')).join('\n\n');
    loadFile({name:'Sample.md',text});
    if(state.dense||blocks.length!==count)throw Error('Unexpected sample layout');
    document.addEventListener('click',()=>{
      const start=window.blockClickStart=performance.now();
      window.twoFrames=new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(performance.now()-start))));
    },true);
    document.addEventListener('focusin',e=>{
      if(e.target===active?.field)window.blockClickTime=performance.now()-window.blockClickStart;
    },true);
  },{count,mixed});
  const result=Object.fromEntries(kinds.map(k=>[k,[]]));
  let last;
  const sequence=[...kinds,...kinds,...kinds];
  // Leaving the final edited paragraph needs one more click.
  if(edit)sequence.push(kinds[0]);
  for(const [step,kind] of sequence.entries()){
    await page.evaluate(()=>{window.blockClickNodes=blocks.map(b=>b.node);window.blockClickTime=null});
    await page.locator('#paper > .block.'+kind).first().click({position:{x:48,y:14}});
    const sample=await page.evaluate(async()=>({ms:window.blockClickTime,frames:await window.twoFrames,
      kind:active?.block.kind,removed:window.blockClickNodes.filter(n=>!n.isConnected).length,
      focused:active?.field===document.activeElement,dirty}));
    assert.equal(sample.kind,kind);
    assert.ok(sample.focused&&sample.dirty===!!(edit&&last)&&sample.ms!=null&&sample.frames>=sample.ms);
    if(!edit)result[kind].push(sample);
    else{
      if(last)result[last].push(sample);
      if(step===sequence.length-1)break;
      await page.keyboard.press('Meta+ArrowRight');
      await page.keyboard.insertText('山');
    }
    last=kind;
  }
  if(edit){
    await page.keyboard.press('Escape');
    assert.deepEqual(await page.evaluate(()=>[state.text.split('山').length-1,dirty,
      renderDocument().every((b,i)=>b.html===blocks[i].html&&b.start===blocks[i].start&&b.end===blocks[i].end)]),[12,true,true]);
  }
  assert.deepEqual(errors,[]);
  await page.close();
  return {version,...Object.fromEntries(kinds.map(k=>{
    const rows=result[k];
    assert.equal(rows.length,3);
    return [k,{focusMs:median(rows.map(x=>x.ms)),twoFramesMs:median(rows.map(x=>x.frames)),
      removed:median(rows.map(x=>x.removed)),samples:rows.map(({ms,frames,removed})=>[ms,frames,removed])}];
  }))};
}
const directory=mkdtempSync(join(tmpdir(),'rillmark-focus-'));
try{
  const files=html.map((path,i)=>pageFile(path,directory,i));
  for(const count of [400,2400])for(const [i,path] of files.entries())
    console.log(JSON.stringify({engine:browserType.name(),build:i,count,edit,...(mixed?{mixed}:{}),...await measure(path,count)}));
}finally{
  rmSync(directory,{recursive:true,force:true});
  await browser.close();
}
