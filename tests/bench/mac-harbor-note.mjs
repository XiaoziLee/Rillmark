// An offline writing session with two inline images and built-up fractions.
// Generate the mock document's small raster pictures only inside the test.
import {test} from '../browser.mjs';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {writeSample} from '../helpers/sample-png.mjs';

await test(async(p,k,f,q)=>{
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    localStorage.setItem('rillmark.tab.formats','1');
    window.ipc={postMessage:raw=>{
      const m=JSON.parse(raw);sent.push(m);
      if(m.op==='image')queueMicrotask(()=>receiveImage(m.path,fixture(m.path)));
    }};
    function fixture(path){
      const c=document.createElement('canvas'),g=c.getContext('2d');
      const chart=path==='harbor.png',dawn=path==='dawn.png';
      c.width=chart?570:30;c.height=chart?136:25;
      const dot=(x,y,r,color)=>{
        g.fillStyle=color;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill();
      };
      const line=(x,y,u,v,color='#d2e3e0',width=1)=>{
        g.beginPath();g.lineWidth=width;g.strokeStyle=color;g.moveTo(x,y);g.lineTo(u,v);g.stroke();
      };
      if(chart){
        g.fillStyle='#eff7f5';g.beginPath();g.roundRect(0,0,c.width,c.height,10);g.fill();
        g.font='12px system-ui';g.textAlign='center';
        const x=i=>49+i*78.5,y=i=>60+33*Math.cos(i*Math.PI/6);
        for(let i=0;i<=6;i++){
          line(x(i),20,x(i),104);
          g.fillStyle='#496965';g.fillText(String(i+6).padStart(2,'0')+':00',x(i),123);
        }
        g.beginPath();g.moveTo(x(0),y(0));
        for(let i=0;i<=120;i++)g.lineTo(x(i/20),y(i/20));
        g.strokeStyle='#14857c';g.lineWidth=2.5;g.stroke();
        g.lineTo(x(6),104);g.lineTo(x(0),104);g.fillStyle='#8bd2c54a';g.fill();
        for(const i of [0,6]){
          dot(x(i),y(i),5,'white');dot(x(i),y(i),3.5,'#167067');
          g.fillStyle='#205e5a';g.font='bold 13px system-ui';
          g.fillText(i?'1.25 m':'0.50 m',x(i)+(i?-4:4),y(i)-11);
        }
      }else{
        const y=dawn?16:12;
        for(let i=0;i<12;i++){
          const a=i*Math.PI/6,dx=Math.cos(a),dy=Math.sin(a);
          if(!dawn||dy<=0)line(15+dx*8,y+dy*8,15+dx*11,y+dy*11,'#dc9134',1.6);
        }
        dot(15,y,6,dawn?'#f49354':'#f3b343');
        if(dawn){
          g.clearRect(0,y,30,12);line(1,16,29,16,'#227f78',1.7);
          line(6,20,24,20,'#65ada1',1.6);
        }
      }
      return c.toDataURL();
    }
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const title='A morning tide',quote='How much did the water rise in six hours?';
  const line='At ![Sunrise](dawn.png) **06:00** the gauge read $\\frac{1}{2}$ m. By ![Noon](noon.png) **12:00** it read $\\frac{5}{4}$ m.';
  const chart='![Water level at the pier](harbor.png)';
  const answer='$$\n\\Delta h = \\left(\\frac{5}{4} - \\frac{1}{2}\\right)\\,\\mathrm{m} = \\frac{3}{4}\\,\\mathrm{m}\n$$';
  const text=['### '+title,'> '+quote,line,chart,answer].join('\n\n');
  const saved=()=>p.evaluate(()=>serialized());
  const capture=async name=>{
    await p.evaluate(async()=>{
      await document.fonts.ready;
      await Promise.all([...paper.querySelectorAll('img')].map(i=>i.decode()));
      for(let i=0;i<3;i++)await new Promise(done=>requestAnimationFrame(done));
    });
    await writeSample('harbor-'+name+'.png',await p.screenshot({animations:'disabled',
      clip:{x:0,y:36,width:850,height:425}}));
  };
  await p.evaluate(()=>rillNative({type:'opened',name:'Harbor.md',text:'',documentId:73}));
  await f.focus();await k.type('### ');
  assert.ok(await q('.mac-structured h3').isVisible());
  await k.insertText(title);await k.press('Enter');await k.type('> ');
  assert.ok(await q('.mac-structured blockquote').isVisible());
  await k.insertText(quote);await k.press('Enter');await k.press('Enter');
  await k.insertText(line);
  assert.equal(await q('.inline-sheet img').count(),2);
  assert.equal(await q('.inline-sheet mfrac').count(),2);
  await k.press('Enter');await k.insertText(chart);await k.press('Enter');await k.insertText(answer);
  await k.press('Escape');assert.equal(await saved(),text);
  await q('#paper p strong').last().click();
  await q('.inline-sheet img').first().click();
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'Sunrise');
  assert.equal(await q('.inline-sheet mfrac').count(),2);
  await capture('caption');
  await k.insertText('Dawn');await k.press('Tab');
  assert.equal(await q('.inline-sheet img').first().getAttribute('alt'),'Dawn');
  const final=text.replace('[Sunrise]','[Dawn]');
  assert.equal(await saved(),final);
  await k.press('Meta+z');assert.equal(await saved(),text);
  await k.press('Meta+Shift+z');assert.equal(await saved(),final);
  await k.press('Escape');
  assert.equal(await q('#paper img').count(),3);
  assert.equal(await q('#paper mfrac').count(),5);
  await capture('reading');
  await writeFile('test-results/Harbor.md',final);
  for(const path of ['dawn.png','noon.png','harbor.png']){
    const url=await q('#paper img[data-path="'+path+'"]').getAttribute('src');
    assert.ok(url.startsWith('data:image/png;base64,'));
    await writeSample(path,Buffer.from(url.split(',')[1],'base64'));
  }
  await k.press('Meta+/');assert.equal(await f.inputValue(),final);
  await k.press('Meta+/');await k.press('Meta+s');
  assert.equal(await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1)?.text),final);
  console.log('Harbor note retained both images and both inline fractions through caption editing, undo, redo and save');
},{width:850,height:590});
