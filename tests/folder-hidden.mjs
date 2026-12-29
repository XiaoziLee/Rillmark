import {test,browserType} from './browser.mjs';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

function controls(q){
  const rules=q('#workspace-exclude'),box=q('#folder-visibility');
  const show=async(show,cancel=false)=>{
    await rules.click();
    assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth));
    const selection=box.locator('#workspace-hidden');
    assert.equal(await selection.inputValue(),show?'hide':'show');
    await selection.selectOption(show?'show':'hide');
    await box.getByText(cancel?'取消':'应用',{exact:true}).click();
    await box.waitFor({state:'detached'});
  };
  return {show,rules,names:()=>q('.workspace-file').evaluateAll(all=>all.map(el=>el.title).sort())};
}

const folder=await mkdtemp(join(tmpdir(),'rill-hidden-'));
try{
  await mkdir(join(folder,'.内部'));
  for(const name of ['.内部/甲.md','.隐私.txt','公开.md','.图片.png','.执行.js'])
    await writeFile(join(folder,name),'星空');
  await test(async(p,k,f,q)=>{
    const {show,names}=controls(q);
    const choose=async(selector,path=folder)=>{
      const pick=p.waitForEvent('filechooser');
      await q(selector).click();
      await (await pick).setFiles(path);
      await q('#workspace-exclude').waitFor();
    };
    await f.fill('保留当前编辑');
    await choose('#workspace');
    assert.deepEqual(await names(),['公开.md']);
    await show(true,true);
    assert.deepEqual(await names(),['公开.md']);
    await show(true);
    const supplied=await p.evaluate(()=>Array.from(workspaceCatalog.root().files,x=>x.webkitRelativePath.split('/').slice(1).join('/')).sort());
    if(browserType.name()==='webkit'&&supplied.length===1){
      // Native WebKit's picker can omit dotfiles. Verify the actual result
      // separately, then exercise the complete tree with a known FileList.
      assert.deepEqual(supplied,['公开.md']);
      assert.deepEqual(await names(),['公开.md']);
      assert.match(await q('#toast').innerText(),/浏览器没有提供隐藏项目/);
      await p.evaluate(()=>{
        const pick=HTMLInputElement.prototype.click;
        HTMLInputElement.prototype.click=function(){
          if(!this.webkitdirectory)return pick.call(this);
          HTMLInputElement.prototype.click=pick;
          const files=['.内部/甲.md','.隐私.txt','公开.md','.图片.png','.执行.js'].map(path=>{
            const f=new File(['星空'],path.split('/').at(-1));
            Object.defineProperty(f,'webkitRelativePath',{value:'文稿/'+path});
            return f;
          });
          Object.defineProperty(this,'files',{value:files});
          this.dispatchEvent(new Event('change'));
        };
      });
      await q('#workspace-choose').click();
      await show(true);
    }
    await q('.workspace-folder').click();
    const expected=['.内部/甲.md','.隐私.txt','公开.md'].sort();
    assert.deepEqual(await names(),expected);
    await q('#workspace-modes button').last().click();
    assert.deepEqual(await names(),expected);
    assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem('rillmark.folderExclusions'))),{rules:'',hideText:false});
    await q('#workspace-quick').click();
    await p.waitForFunction(()=>document.querySelectorAll('#quick-open [role=option]').length===3);
    await k.press('Escape');
    await q('#workspace-search').click();await q('#folder-search input').fill('星空');
    await p.waitForFunction(()=>document.querySelectorAll('#folder-search mark').length===3);
    await k.press('Escape');
    await show(false);
    assert.deepEqual(await names(),['公开.md']);
    assert.equal(await f.inputValue(),'保留当前编辑');
    await show(true);
    await choose('#workspace-choose');
    await p.waitForFunction(()=>!workspaceCatalog.root().showHidden);
    assert.deepEqual(await names(),['公开.md']);
    await p.evaluate(()=>{
      // Simulate a browser which supplies only hidden files and a bad entry.
      const choose=HTMLInputElement.prototype.click;
      HTMLInputElement.prototype.click=function(){
        if(!this.webkitdirectory)return choose.call(this);
        const files=['.草稿.md','../溢出.md','./溢出.md'].map(name=>{
          const file=new File(['正文'],name.split('/').at(-1));
          Object.defineProperty(file,'webkitRelativePath',{value:'子目录/'+name});
          return file;
        });
        Object.defineProperty(this,'files',{value:files});
        this.dispatchEvent(new Event('change'));
      };
    });
    await q('#workspace-choose').click();
    assert.deepEqual(await names(),[]);
    await show(true);
    assert.deepEqual(await names(),['.草稿.md']);
    assert.equal(await q('.workspace-folder').count(),0);
  });
}finally{await rm(folder,{recursive:true,force:true})}

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.outbox=[];
    window.ipc={postMessage:text=>outbox.push(JSON.parse(text))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const {show,rules,names}=controls(q);
  const reply=info=>p.evaluate(info=>rillNative(info),info);
  const sent=()=>p.evaluate(()=>outbox.filter(m=>m.op==='folderVisibility'));
  const setRoot=async(showHidden,key)=>{
    const entries=[{name:'公开.md',key:key+'a',folder:false}];
    if(showHidden)entries.push({name:'.隐私.md',key:key+'b',folder:false});
    await reply({type:'folder',root:true,name:'工作区',key,entries,showHidden});
  };
  await reply({type:'opened',name:'编辑.md',text:'',size:0,documentId:8});
  await f.fill('保留原文');
  await q('#workspace').click();await setRoot(false,'first');
  await show(true,true);
  assert.deepEqual(await sent(),[]);
  await show(true);
  assert.deepEqual(await sent(),[{op:'folderVisibility',key:'first',hidden:true,documentId:8}]);
  assert.ok(await rules.isDisabled());
  await reply({type:'cancelled'});
  assert.deepEqual(await names(),['公开.md']);
  await show(true);await setRoot(true,'second');
  assert.deepEqual(await names(),['.隐私.md','公开.md']);
  await show(false);
  assert.deepEqual((await sent()).at(-1),{op:'folderVisibility',key:'second',hidden:false,documentId:8});
  await setRoot(false,'third');
  await q('#workspace-quick').click();
  await reply({type:'recents',rows:[{name:'.隐私.md',relative:'.隐私.md',folder:false,key:'hidden'}]});
  assert.deepEqual(await q('#quick-matches strong').allTextContents(),['公开.md']);
  await k.press('Escape');
  assert.equal(await f.inputValue(),'保留原文');
  assert.ok(await p.evaluate(()=>dirty&&!switching));
},{width:358,height:740});
