import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const html=await readFile(process.env.RILLMARK_PREVIEW==='1'?'target/preview/index.html':'dist/index.html');

await test(async p=>{
  // Exercise real storage events in one browser context. No network request
  // escapes the route, even on engines with per-file localStorage policies.
  const context=await p.context().browser().newContext({viewport:{width:740,height:680}});
  const errors=[];
  try{
    await context.route('**/*',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:html}));
    async function editor(){
      const page=await context.newPage();
      page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(12000);
      await page.goto('https://rillmark.invalid/index.html');
      await page.waitForSelector('body[data-ready]');
      return page;
    }
    const one=await editor(),two=await editor();
    const toggle=key=>one.evaluate(key=>{
      if(!$('#view-panel'))$('#view').click();
      $('#syntax-'+key).click();
    },key);
    const q=selector=>two.locator(selector),k=two.keyboard;
    const original='\ufeff'+Array.from({length:120},(_,i)=>'段落'+i+' ==标记== x^2^\r\n\r\n').join('');
    await two.evaluate(text=>{
      loadFile({name:'试稿.md',text});
      draw(state.text.indexOf('段落60'));
    },original);
    await k.insertText('新');
    const prior=await two.evaluate(()=>{
      window.existing=active.field;
      window.editY=active.node.getBoundingClientRect().top;
      existing.setSelectionRange(1,5,'backward');
      return scrollPane.scrollTop;
    });
    assert.ok(prior>0);
    await toggle('highlight');
    const notice=q('#syntax-notice');
    await notice.waitFor();
    assert.match(await notice.textContent(),/高亮/);
    assert.deepEqual(await two.evaluate(()=>[syntaxFeatures.highlight,existing===active.field,
      dirty,scrollPane.scrollTop,$('#paper mark')]),[false,true,true,prior,null]);
    await q('#syntax-later').click();await notice.waitFor({state:'hidden'});
    await two.evaluate(()=>dispatchEvent(new Event('focus')));
    assert.ok(await notice.isHidden());
    await toggle('superscript');await notice.waitFor();
    await q('#syntax-later').click();await q('#view').click();
    await q('#syntax-review').click();
    await notice.waitFor({state:'hidden'});
    const snapshot=await two.evaluate(()=>[serialized(),dirty,active.field.selectionDirection,...selection(),
      active.node.getBoundingClientRect().top-editY]);
    assert.deepEqual(snapshot.slice(0,-1),[original.replace('段落60','新段落60'),true,'backward',1,5]);
    assert.ok(Math.abs(snapshot.at(-1))<3,'edited paragraph moved '+snapshot.at(-1)+' px');
    assert.equal(await q('#paper mark').count(),119);
    assert.equal(await q('#paper sup').count(),119);
    assert.deepEqual(await one.evaluate(()=>[dirty,$('#syntax-notice').hidden]),[false,true]);
    await k.press('Control+z');
    assert.deepEqual(await two.evaluate(()=>[serialized(),dirty,syntaxFeatures.highlight]),[original,false,true]);
    await k.press('Control+y');
    assert.equal(await two.evaluate(()=>serialized()),original.replace('段落60','新段落60'));

    await toggle('alerts');await notice.waitFor();
    await toggle('alerts');await notice.waitFor({state:'hidden'});
    await one.evaluate(()=>localStorage.setItem('rillmark.syntax.unknown','1'));
    await two.evaluate(()=>dispatchEvent(new Event('focus')));
    assert.ok(await notice.isHidden());
    await one.evaluate(()=>localStorage.clear());
    await notice.waitFor();
    await q('#syntax-apply').click();
    assert.deepEqual(await two.evaluate(()=>[syntaxFeatures.highlight,syntaxFeatures.emoji,
      syntaxFeatures.superscript,localStorage.length,dirty]),[false,true,false,0,true]);
    assert.deepEqual(errors,[]);
  }finally{await context.close()}
});

await test(async(p,k,f,q)=>{
  const app=q('#syntax-apply');
  const emulate=key=>p.evaluate(key=>{
    localStorage.setItem('rillmark.syntax.'+key,'1');
    dispatchEvent(new Event('focus'));
  },key);
  await f.fill('正文');
  await f.dispatchEvent('compositionstart');
  await f.evaluate(el=>{
    el.value='正文zhong';
    el.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true}));
  });
  await emulate('highlight');
  await app.click();
  assert.deepEqual(await p.evaluate(()=>[composing,state.text,active.field.value,syntaxFeatures.highlight]),
    [true,'正文','正文zhong',false]);
  await f.evaluate(el=>el.value='正文中');
  await f.dispatchEvent('compositionend');
  await p.evaluate(()=>{pendingSave={}});
  await app.click();assert.ok(await app.isVisible());
  await p.evaluate(()=>{pendingSave=null});
  await app.click();
  assert.deepEqual(await p.evaluate(()=>[state.text,syntaxFeatures.highlight]),['正文中',true]);
  await k.press('Control+z');assert.equal(await f.inputValue(),'正文');

  await q('#source').click();
  await f.evaluate(el=>{window.sourceField=el;el.setSelectionRange(0,2,'backward')});
  await emulate('physics');await app.click();
  assert.deepEqual(await p.evaluate(()=>[state.raw,active.field===sourceField,...selection(),active.field.selectionDirection]),
    [true,true,0,2,'backward']);
  await q('#source').click();
  await emulate('smart');
  await p.evaluate(()=>{
    draw(state.text.length);
    window.typeOne=letter=>{
      const el=active.field;
      el.setRangeText(letter,el.selectionStart,el.selectionEnd,'end');
      el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:letter}));
    };
    typeOne('A');$('#syntax-apply').click();typeOne('B');
  });
  await k.press('Control+z');assert.equal(await f.inputValue(),'正文A');
  await k.press('Control+z');assert.equal(await f.inputValue(),'正文');

  await p.evaluate(async()=>{
    loadFile({name:'准备.md',text:''});
    await webOpen(new File(['开头\n\n'+'==字==\n\n'.repeat(270000)],'长稿.md'));
    await flow.jump({page:0,offset:0});
    localStorage.setItem('rillmark.syntax.highlight','0');
    dispatchEvent(new Event('focus'));
    typeOne('甲');$('#syntax-apply').click();typeOne('乙');
  });
  assert.equal(await q('#paper mark').count(),0);
  await k.press('Control+z');await p.waitForFunction(()=>active?.field?.value==='甲开头');
  assert.equal(await p.evaluate(()=>pageEdits.size),1);
  await k.press('Control+z');await p.waitForFunction(()=>active?.field?.value==='开头'&&!dirty);
  assert.deepEqual(await p.evaluate(()=>[pageEdits.size,state.large]),[0,true]);

  await p.evaluate(async()=>{
    const source='|甲|乙|\n|--|--|\n'+'|一|二|\n'.repeat(240000);
    await webOpen(new File([source],'长表.md'));
    const row=state.text.indexOf('|一|');
    draw(row+1,row+1,{fragmentRow:row,col:0,still:true});
  });
  await k.press('Alt+Shift+ArrowDown');
  const chosen=q('#paper [aria-selected=true]');
  assert.equal(await chosen.count(),2);
  await emulate('highlight');
  for(const width of [360,1040]){
    await p.setViewportSize({width,height:630});
    const hint=q('#stream-grid-hint'),notice=q('#syntax-notice');
    const a=await hint.boundingBox(),b=await notice.boundingBox();
    assert.ok(a.y+a.height<=b.y||b.y+b.height<=a.y,'syntax and row controls overlap at '+width+'px');
    for(const panel of [hint,notice]){
      assert.ok(await panel.locator('button').evaluateAll(buttons=>buttons.length>1&&buttons.every(button=>{
        const rect=button.getBoundingClientRect();
        return rect.left>=0&&rect.right<=innerWidth&&rect.top>=0&&rect.bottom<=innerHeight&&
          button.contains(document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2));
      })),'controls must be clickable at '+width+'px');
    }
    await app.click();
    assert.ok(await app.isVisible());
    assert.match(await q('#toast').textContent(),/跨段选择/);
    await hint.getByText('删除所选行…').click();
    await q('#stream-row-confirm').getByText('取消').click();
    assert.equal(await chosen.count(),2);
    assert.deepEqual(await p.evaluate(()=>[dirty,syntaxFeatures.highlight]),[false,false]);
  }
  await q('#syntax-later').click();
  assert.equal(await chosen.count(),2);
  assert.ok(await app.isHidden());
  const toastTop=()=>p.evaluate(()=>getComputedStyle($('#toast')).bottom);
  const moved=await toastTop();
  await k.press('Escape');
  assert.equal(await chosen.count(),0);
  assert.equal(await q('#stream-grid-hint').count(),0);
  assert.notEqual(await toastTop(),moved,'clear the temporary notification placement when the selection closes');
  assert.ok(await p.evaluate(()=>!document.body.classList.contains('stream-grid-active')));
},{width:370,height:630});
console.log('Window-to-window syntax offers preserve source, selection, scroll, IME and separate undo groups');
