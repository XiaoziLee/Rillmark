import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async (p,k,f,q)=>{
  const entry=path=>q('#workspace-tree').getByTitle(path,{exact:true});
  const other=q('.workspace-other'),details=q('#workspace-other-info');
  const openRules=()=>q('#workspace-exclude').click();
  async function configure(show,images=false,glob='',hidden=false){
    await openRules();
    await q('#workspace-other').selectOption(show?'show':'hide');
    await q('#workspace-pictures').selectOption(images?'show':'hide');
    await q('#workspace-hidden').selectOption(hidden?'show':'hide');
    await q('#folder-visibility textarea').fill(glob);
    await q('#folder-visibility [type=submit]').click();
    await q('#folder-visibility').waitFor({state:'detached'});
  }
  const fakeClipboard=()=>p.evaluate(()=>{
    window.copies=[];
    document.execCommand=name=>{
      if(name!=='copy')return false;
      // Firefox gives constructed ClipboardEvents a different DataTransfer.
      // Capture the writes directly without accessing the system clipboard.
      const event=new Event('copy',{cancelable:true,bubbles:true});
      const data={};
      Object.defineProperty(event,'clipboardData',{value:{setData:(type,value)=>{data[type]=value}}});
      document.dispatchEvent(event);
      copies.push(data);return event.defaultPrevented;
    };
  });
  async function pick(paths,button='#workspace-choose'){
    // Use deterministic names, dates and File handles even on platforms
    // whose directory picker filters hidden items or disallows '<'.
    await p.evaluate(paths=>{
      window.reads=[];
      const click=HTMLInputElement.prototype.click;
      HTMLInputElement.prototype.click=function(){
        if(!this.webkitdirectory)return click.call(this);
        HTMLInputElement.prototype.click=click;
        const files=paths.map((path,i)=>{
          const file=new File(['星空是一次检索'],path.split('/').at(-1),{lastModified:1600000000000+i*86400000});
          Object.defineProperty(file,'webkitRelativePath',{value:'工作/'+path});
          for(const method of ['slice','arrayBuffer','stream','text']){
            const read=file[method];
            file[method]=function(...args){reads.push(path);return read.apply(this,args)};
          }
          return file;
        });
        Object.defineProperty(this,'files',{value:files});
        this.dispatchEvent(new Event('change'));
      };
    },paths);
    await q(button).click();
  }
  async function checkFile(tile,path){
    assert.deepEqual(await tile.evaluate(n=>[n.draggable,n.workspaceEntry,n.pictureEntry,n.otherEntry.key,n.otherEntry.file,
      n.hasAttribute('aria-current'),n.hasAttribute('aria-keyshortcuts')]),[false,undefined,undefined,undefined,undefined,false,false]);
    await tile.focus();
    for(const key of ['Alt+Enter','Shift+Enter','F2','Backspace','Delete'])await k.press(key);
    assert.equal(await q('dialog[open]').count(),0);
    assert.ok(await tile.evaluate(n=>{
      const event=new Event('dragstart',{bubbles:true,cancelable:true});
      n.dispatchEvent(event);return event.defaultPrevented;
    }));
    await k.press('Shift+F10');
    await details.waitFor();
    assert.equal(await q('#folder-actions').count(),0);
    assert.equal(await details.locator('strong').innerText(),path);
    assert.match(await details.locator('small').innerText(),/修改/);
    await details.getByText('复制相对路径').click();
    await tile.focus();await k.press('Control+c');
    assert.deepEqual(await p.evaluate(()=>copies),[{'text/plain':path},{'text/plain':path}]);
    // close() clears the open flag synchronously but queues the close event.
    assert.deepEqual(await tile.evaluate(node=>{
      node.click();
      const prior=document.querySelector('#workspace-other-info');
      prior.close();
      node.click();
      const boxes=document.querySelectorAll('#workspace-other-info');
      const state=[boxes.length,prior.isConnected,boxes[0].open];
      document.querySelector('#workspace-other-info[open]').close();
      return state;
    }),[1,false,true]);
    await tile.click({button:'right'});
    assert.equal(await details.locator('button').count(),2);
    await k.press('Escape');
    await tile.focus();await k.press('Enter');
    await details.waitFor();await k.press('Escape');
    assert.equal(await q('#workspace-picture,#folder-actions').count(),0);
  }

  await fakeClipboard();
  await f.fill('未保存的原稿');
  const unsafe='杂项/发布/甲 <img src=x>.html';
  const files=['杂项/发布/archive.zip','杂项/图/例.png',unsafe,'曲目.wav','杂项/readme',
    '同组/附件.xls','同组/文稿.md','文稿.txt','.私密.exe','.隐藏/内部.zip','脚本.js'];
  await pick(files,'#workspace');
  assert.equal(await other.count(),0);
  assert.equal(await entry('杂项').count(),0);
  assert.equal(await entry('同组').count(),1);
  await configure(true);
  await entry('杂项').click();
  assert.equal(await entry('杂项/图').count(),0);
  await entry('杂项/发布').click();await k.press('ArrowRight');
  assert.ok(await q('.workspace-other:focus').count());
  assert.equal(await q('#workspace-tree img,#workspace-tree script').count(),0);
  await checkFile(entry(unsafe),unsafe);
  await entry(unsafe).focus();await k.press('ArrowLeft');
  assert.equal(await q('#workspace-tree :focus').getAttribute('title'),'杂项/发布');
  assert.deepEqual(await p.evaluate(()=>reads),[]);
  assert.ok(await p.evaluate(()=>{
    const root=workspaceCatalog.root();
    const txt=root.entries.find(row=>row.name==='文稿.txt').file;
    return workspaceMedia.get(txt).has('工作/曲目.wav')&&workspaceImages.get(txt).has('工作/杂项/图/例.png');
  }));
  await configure(false,true);
  assert.equal(await entry('杂项/发布').count(),0);
  assert.equal(await entry('杂项/图').count(),1);
  await configure(true,true,'**/*.zip\n脚本.js');
  assert.equal(await entry('杂项/发布/archive.zip').count(),0);
  assert.equal(await entry('脚本.js').count(),0);
  assert.ok(await entry(unsafe).isVisible());
  await q('#workspace-filter').fill('附件');
  assert.equal(await other.count(),1);
  await q('#workspace-filter').fill('');
  await q('#workspace-modes button').last().click();
  assert.equal(await other.count(),0);
  assert.equal(await q('.workspace-file').count(),2);
  await q('#workspace-quick').click();
  await p.waitForFunction(()=>document.querySelectorAll('#quick-open [role=option]').length===2);
  await k.press('Escape');
  await q('#workspace-search').click();await q('#folder-search input').fill('星空');
  await p.waitForFunction(()=>document.querySelector('#folder-search output')?.textContent.startsWith('2 个文稿'));
  assert.equal(await q('#folder-search mark').count(),2);
  await k.press('Escape');
  assert.ok(await p.evaluate(()=>reads.length&&reads.every(file=>/\.(md|txt)$/.test(file))));
  assert.equal(await f.inputValue(),'未保存的原稿');
  await q('#workspace-modes button').first().click();
  await configure(true,false,'',true);
  assert.equal(await entry('.私密.exe').count(),0);
  assert.equal(await entry('.隐藏').count(),0);

  await p.evaluate(()=>loadFile({name:'空稿.md',text:''}));
  await p.reload();await q('body[data-ready]').waitFor();
  await pick(['只有/备份.dat'],'#workspace');
  assert.ok(await entry('只有').isVisible(),'visibility survives a reload');
  await entry('只有').click();
  assert.equal(await other.count(),1);
  await openRules();
  await q('#folder-visibility').getByText('清空',{exact:true}).click();
  await q('#folder-visibility [type=submit]').click();
  assert.equal(await entry('只有').count(),0);
  assert.match(await q('#workspace-note').innerText(),/其他文件/);
  await configure(true,true);
  await pick([...Array.from({length:1025},(_,i)=>'item'+i+'.bin'),'先读.md','素材.png']);
  assert.match(await q('#workspace-note').innerText(),/1,024 个其他文件/);
  await q('#workspace-filter').fill('item1024.bin');
  assert.equal(await other.count(),0);
  assert.match(await q('#workspace-note').innerText(),/没有匹配.*1,024 个其他文件/);
  assert.deepEqual(await p.evaluate(()=>{
    const root=workspaceCatalog.root();
    return [root.entries.length,root.pictures.length,root.otherFiles.length,root.otherFilesTruncated,reads.length];
  }),[1,1,1024,true,0]);

  await p.addInitScript(()=>{window.messages=[];window.ipc={postMessage:raw=>messages.push(JSON.parse(raw))}});
  await p.reload();await q('body[data-ready]').waitFor();
  await fakeClipboard();
  await p.clock.install();
  const reply=info=>p.evaluate(info=>rillNative(info),info);
  const root={type:'folder',root:true,key:'root',name:'资料',entries:[{name:'文稿.md',key:'md',folder:false},
    {name:'附件',key:'dir',folder:true}],stamp:'1'};
  const child={type:'folder',root:false,key:'dir',name:'附件',entries:[],stamp:'1',
    otherFiles:[{name:'只读.zip',modified:1600000000000,created:1590000000000}]};
  await q('#workspace').click();await reply(root);
  await entry('附件').click();await reply(child);
  await checkFile(entry('附件/只读.zip'),'附件/只读.zip');
  const poll=async info=>{
    for(let i=0;i<6;i++){
      await p.clock.fastForward(1450);
      const requests=await p.evaluate(()=>{
        const jobs=messages.filter(r=>r.op==='watchFolder');
        window.messages=messages.filter(r=>r.op!=='watchFolder');return jobs;
      });
      assert.ok(requests.length<=1);
      const job=requests[0];
      if(!job)continue;
      if(job.key==='dir')return reply({...child,...info,watch:job.id});
      await reply({type:'folder',key:job.key,watch:job.id,unchanged:true});
    }
    assert.fail('missing attachment directory poll');
  };
  await q('#workspace-order select').selectOption('modified');
  await other.focus();
  const time=await other.locator('small').innerText();
  await poll({otherFiles:[{...child.otherFiles[0],modified:1700000000000}]});
  assert.notEqual(await other.locator('small').innerText(),time);
  assert.equal(await q('.workspace-other:focus').count(),1);
  await poll({otherFiles:[{name:'新.pdf'}],otherFilesTruncated:true});
  assert.equal(await entry('附件/只读.zip').count(),0);
  assert.ok(await entry('附件/新.pdf').isVisible());
  assert.match(await q('#workspace-note').innerText(),/1,024 个其他文件/);
  await poll({otherFiles:[]});
  assert.equal(await other.count(),0);
  assert.doesNotMatch(await q('#workspace-note').innerText(),/其他文件/);
  assert.deepEqual(await p.evaluate(()=>messages.filter(m=>/Entry|Window|FolderSearch|image|move/i.test(m.op))),[]);
});
console.log('Metadata-only files stay isolated across visibility filters, glob, search, keyboard, copy and desktop polls');
