import {test} from './browser.mjs';
import assert from 'node:assert/strict';

const text='# 主题预览\n\n> 示例\n\n[阅读](#主题预览)\n\n|甲|乙|\n|---|---|\n|一|二|\n|三|四|\n\n$$\n\\frac{1}{2}\n$$\n\n~~~rust\nfn main() {}\n~~~';
const load=p=>p.evaluate(text=>loadFile({name:'预览.md',text}),text);
const wait=(p,id)=>p.waitForFunction(id=>document.documentElement.dataset.theme===id,id);
function contrast(a,b) {
  function luminance(color) {
    return color.match(/\d+/g).slice(0,3).reduce((sum,n,i)=>{
      const channel=n/255;
      return sum+[.2126,.7152,.0722][i]*(channel<=.04045?channel/12.92:((channel+.055)/1.055)**2.4);
    },0);
  }
  const x=luminance(a),y=luminance(b);
  return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}
const sample=p=>p.evaluate(()=>{
  const css=sel=>getComputedStyle(document.querySelector(sel));
  return {
    id:document.documentElement.dataset.theme,
    scheme:css('html').colorScheme,paper:css('body').backgroundColor,
    ink:css('#paper').color,link:css('#paper a').color,muted:css('#paper blockquote').color,
    wash:css('#paper th').backgroundColor,tint:css('#paper tbody tr:nth-child(2)').backgroundColor,
    heading:css('#paper th').color,math:css('#paper math').color,
    keyword:css('.syntax-keyword').color,code:css('pre').backgroundColor
  };
});
await test(async(p,k,f,q)=>{
  await p.emulateMedia({colorScheme:'light'});
  await load(p);
  await wait(p,'white');
  await q('#view').click();
  const backgrounds=new Set();
  for (const [mode,ids] of [['light',['white','paper','mint']],['dark',['ink','wood','ocean']]]) {
    await p.emulateMedia({colorScheme:mode});
    await wait(p,ids[0]);
    assert.equal(await q('.theme-packs small:visible').count(),1);
    assert.ok(await q('.theme-packs[data-mode='+mode+'] small').isVisible());
    for (const id of ids) {
      const option=q('#theme-'+mode+'-'+id);
      await option.click();
      assert.equal(await option.getAttribute('aria-pressed'),'true');
      assert.ok(await option.evaluate(b=>getComputedStyle(b,'::before').backgroundImage.includes('gradient')));
      const c=await sample(p);
      assert.equal(c.id,id);
      assert.equal(c.scheme,mode);
      backgrounds.add(c.paper);
      assert.equal(c.code,c.tint);
      assert.equal(c.ink,c.math);
      assert.equal(c.ink,c.heading);
      assert.ok(contrast(c.keyword,c.code)>=4.5,JSON.stringify(c));
      for (const bg of [c.paper,c.wash,c.tint]) for (const fg of [c.ink,c.muted,c.link])
        assert.ok(contrast(fg,bg)>=4.5,[id,fg,bg,contrast(fg,bg)].join(' '));
    }
  }
  assert.equal(backgrounds.size,6);
  const dark=await sample(p);
  await q('#theme-light-paper').click();
  assert.deepEqual(await sample(p),dark);
  await p.emulateMedia({colorScheme:'light'});
  await wait(p,'paper');
  await q('#appearance-dark').click();
  assert.deepEqual(await sample(p),dark);
  await p.reload();
  await q('body[data-ready]').waitFor();
  await load(p);
  assert.deepEqual(await sample(p),dark);
  await q('#view').click();
  await q('#appearance-system').click();
  await wait(p,'paper');
  assert.ok(await p.evaluate(text=>!dirty&&serialized()===text,text));
  await p.emulateMedia({colorScheme:'dark'});
  await wait(p,'ocean');
  await p.evaluate(()=>dispatchEvent(new Event('beforeprint')));
  await p.emulateMedia({media:'print'});
  assert.deepEqual(await q('#print-document').evaluate(el=>{
    return [getComputedStyle(document.body).backgroundColor,getComputedStyle(el).color];
  }),['rgb(255, 255, 255)','rgb(34, 34, 34)']);
},{width:768,height:720});

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    localStorage.setItem('rillmark.theme-light','url(https://invalid.test/theme.css)');
    localStorage.setItem('rillmark.theme-dark','mint');
  });
  const network=[];
  p.on('request',r=>{if(/^https?:/.test(r.url())) network.push(r.url());});
  await p.reload();
  await q('body[data-ready]').waitFor();
  await p.emulateMedia({colorScheme:'light'});
  await wait(p,'white');
  await p.emulateMedia({colorScheme:'dark'});
  await wait(p,'ink');
  await f.fill('书写一段文字');
  await f.evaluate(el=>{window.editorField=el;el.setSelectionRange(1,4,'backward');});
  await q('#view').click();
  await q('#theme-dark-ocean').click();
  assert.ok(await q('#view-panel').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await k.press('Escape');
  assert.ok(await f.evaluate(el=>el===window.editorField&&document.activeElement===el&&
    el.selectionStart===1&&el.selectionEnd===4&&el.selectionDirection==='backward'));
  await k.press('Control+z');
  assert.equal(await f.inputValue(),'');
  assert.deepEqual(network,[]);
},{width:320,height:390});
