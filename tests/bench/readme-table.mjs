// Capture two views of the very same note. The left frame is switched
// to source mode with the actual shortcut after typing the whole table.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {browserType} from '../browser.mjs';

const zh=process.argv.includes('--zh');
const title=zh?'回声记录':'Echo log',labels=zh?['时间','距离']:['Time','Distance'];
const formula='\\(d=\\frac{340t}{2}\\)';
const rows=[1,2,3].map(t=>[t+(zh?' 秒':' s'),170*t+(zh?' 米':' m')]);
const input='|'+labels.join('|')+'|';
const grid=[labels,['---','---'],...rows].map(r=>'| '+r.join(' | ')+' |').join('\n');
const source='### '+title+'\n\n'+formula+'\n\n'+grid;
const folder='test-results/table-'+(zh?'zh':'en');
const frame=folder+'/table.html';
mkdirSync(folder,{recursive:true});
writeFileSync(frame,`<!doctype html><meta charset="utf-8"><style>
 body{margin:0;display:flex;align-items:center;justify-content:center;gap:24px;height:100vh;overflow:hidden}
 main{position:fixed;inset:0;z-index:-1;border-radius:16px;background:url(../../docs/art/valley.svg) center/100% 100% no-repeat}
 iframe{width:424px;height:326px;border:0;border-radius:12px;box-shadow:0 12px 30px -8px #06273366,0 0 0 1px #27445121}
 @media(max-width:560px){body{flex-direction:column;gap:16px}iframe{width:350px;height:338px}iframe:first-of-type{height:308px}}
 @media(prefers-color-scheme:dark){iframe{box-shadow:0 16px 26px -10px #050d18b3,0 0 0 1px #ffffff29}}
 </style><main></main><iframe title="Source" src="../../dist/index.html"></iframe><iframe title="Reading" src="../../dist/index.html"></iframe>`);
const browser=await browserType.launch();
try{
  for(const colorScheme of ['light','dark'])for(const narrow of [false,true]){
    const id=(zh?'table-':'table-en-')+colorScheme+(narrow?'-narrow':'');
    const viewport=narrow?{width:392,height:730}:{width:960,height:406};
    const page=await browser.newPage({viewport,colorScheme,deviceScaleFactor:2,reducedMotion:'reduce'});
    page.setDefaultTimeout(6000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('network request')});
    await page.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
    await page.goto(pathToFileURL(frame).href);
    const [a,b]=page.mainFrame().childFrames(),k=page.keyboard;
    for(const panel of [a,b]){
      await panel.waitForSelector('body[data-ready]');
      await panel.addStyleTag({content:'#count{visibility:hidden!important}'});
    }
    const open=(panel,text)=>panel.evaluate(text=>rillNative({type:'opened',documentId:7,name:'Echo.md',text}),text);
    await open(a,'');
    const field=a.locator('#paper textarea');
    await field.first().focus();
    await k.type('### ');await a.locator('.mac-heading-draft').waitFor();
    await k.insertText(title);await k.press('Enter');await k.insertText(formula);await k.press('Enter');
    await k.insertText(input);await k.press('Enter');
    const focused=a.locator('.grid-editor input:focus');
    for(const [i,value] of rows.flat().entries()){
      if(i)await k.press('Tab');
      assert.deepEqual(await focused.evaluate(el=>[+el.dataset.row,+el.dataset.col]),[Math.floor(i/2)+1,i%2]);
      await k.insertText(value);
    }
    await k.press('Escape');
    const actual=await a.evaluate(()=>serialized());
    assert.equal(actual,source);
    await k.press('Meta+/');
    await a.waitForFunction(()=>state.raw);
    assert.equal(await field.first().inputValue(),source);
    await open(b,actual);
    await b.locator('mfrac').waitFor();
    assert.deepEqual(await b.locator('tbody td').allTextContents(),rows.flat());
    await page.mouse.move(0,0);
    for(const panel of [a,b]){
      await panel.evaluate(async()=>{await document.fonts.ready;scrollPane.scrollTop=0});
      await panel.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))));
      assert.equal(await panel.evaluate(()=>serialized()),source);
    }
    for(const line of [a.locator('#source-lines span').filter({hasText:/^9$/}),b.locator('tbody tr').last()]){
      assert.ok(await line.evaluate(el=>{
        const r=el.getBoundingClientRect();
        return r.height>0&&r.top>0&&r.bottom<=innerHeight-28;
      }),id+' last row must clear the footer');
    }
    await page.screenshot({path:folder+'/'+id+'.png',omitBackground:true,animations:'disabled',caret:'hide'});
    execFileSync('cwebp',['-quiet','-lossless',folder+'/'+id+'.png','-o',folder+'/'+id+'.webp']);
    assert.deepEqual(errors,[]);
    console.log(id,'source, formula and three table rows match');
    await page.close();
  }
}finally{await browser.close()}
