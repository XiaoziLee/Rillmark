import {test,browserType} from './browser.mjs';
import {settings,pdfTool} from './print-pdf.js';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(15000);
  const source='# 标题\n\n正文\n\n| 字段 |\n| --- |\n| 内容 |';
  const files={
    '纸页.css':'/* private </style> */#write{max-width:630px;--focus-opacity:.55} h1{color:#155633} p{font-family:Georgia,serif}',
    'base.user.css':'h1{color:#565656} table th{font-weight:500}',
    '纸页.user.css':'h1{color:#641658;background-color:#f9eda3} p{line-height:2.2}'
  };
  const network=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())});
  const isolated=await p.evaluate(()=>localThemeRules.compile([{
    text:'#write{background-image:local} p{font-family:PrivateFace,Georgia,serif}',
    faces:[{family:'PrivateFace'}],background:'private-paper'
  }],'print'));
  assert.equal(isolated.background,null);
  assert.match(isolated.css,/#print-document>p\{font-family:Georgia,serif\}/);
  assert.doesNotMatch(isolated.css,/PrivateFace|private-paper|background-image|url\(/);
  const theme=async()=>{await q('#view').click();await q('#local-themes').click()};
  const apply=()=>q('#print-settings [type=submit]').click();
  const show=async()=>{
    await p.emulateMedia({media:'print'});
    await p.evaluate(()=>dispatchEvent(new Event('beforeprint')));
    return q('#print-layout').textContent();
  };
  const hide=async()=>{
    await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
    await p.emulateMedia({media:'screen'});
    assert.equal(await q('#print-layout,#print-document').count(),0);
  };
  const ink=()=>q('#print-document h1').evaluate(el=>getComputedStyle(el).color);
  await p.evaluate(text=>loadFile({name:'样本.md',text}),source);
  await theme();
  await q('#local-input').setInputFiles(Object.entries(files).map(([name,text])=>({
    name,mimeType:'text/css',buffer:Buffer.from(text)
  })));
  await q('#local-list label').nth(2).waitFor();
  await q('#local-close').click();
  let field=await settings(q);
  await field('palette').selectOption('reader');
  await apply();
  assert.doesNotMatch(await show(),/#641658/);
  await hide();
  field=await settings(q);
  await field('palette').selectOption('local');
  await field('left').fill('21.5');
  assert.ok(await q('.print-local').isVisible());
  await apply();
  await p.evaluate(()=>document.querySelector('#local-document-style').textContent='h1{color:#ff0102}');
  const css=await show();
  assert.match(css,/#print-document>h1\{[^}]*#641658/);
  assert.match(css,/21\.5mm/);
  assert.doesNotMatch(css,/private|纸页|#paper|#155633|#ff0102|630px|focus-opacity|@media screen|@font-face|url\(/);
  assert.equal(await ink(),'rgb(100, 22, 88)');
  assert.equal(await q('#print-document p').evaluate(el=>getComputedStyle(el).fontFamily.replace(/\s/g,'')),'Georgia,serif');
  assert.equal(await q('#print-document th').evaluate(el=>getComputedStyle(el).fontWeight),'500');
  if(browserType.name()==='chromium'){
    const pdf=await p.pdf({preferCSSPageSize:true,printBackground:true});
    const image=pdfTool('pdftoppm',['-singlefile','-scale-to','500','-'],pdf);
    if(image){
      const header=/^P6\s+\d+\s+\d+\s+255\s/.exec(image.subarray(0,50).toString('ascii'));
      let yellow=0;
      for(let i=header[0].length;i<image.length;i+=3)
        if(Math.abs(image[i]-249)<3&&Math.abs(image[i+1]-237)<3&&Math.abs(image[i+2]-163)<3)yellow++;
      assert.ok(yellow>500,yellow);
    }
  }
  await hide();
  await p.reload();await p.waitForSelector('body[data-ready]');
  await p.evaluate(async source=>{
    const fill=('<!-- '+'京'.repeat(16000)+' -->\n\n').repeat(48);
    await webOpen(new File([fill,source],'长文.md'));
    window.print=()=>window.requested=true;
  },source);
  field=await settings(q);
  assert.equal(await field('palette').inputValue(),'local');
  await field('cancel').click();
  await q('#export').click();await q('#print').click();
  await p.waitForFunction(()=>window.requested);
  assert.match(await show(),/#641658/);
  assert.equal(await ink(),'rgb(100, 22, 88)');
  await hide();
  await theme();await q('#local-enabled').uncheck();await q('#local-close').click();
  await p.evaluate(text=>loadFile({name:'普通.md',text}),source);
  assert.doesNotMatch(await show(),/#641658/);
  await hide();
  assert.deepEqual(network,[]);
});
console.log('Print theme opt-in, isolated local rules, physical output, large manuscripts and cleanup OK');
