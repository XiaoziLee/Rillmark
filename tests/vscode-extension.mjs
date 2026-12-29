import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
const require=createRequire(import.meta.url);
const manifest=require('../extensions/vscode/package.json');
const {filePath,plan,launch}=require('../extensions/vscode/launch');
const {open}=require('../extensions/vscode/extension');

const uri=fsPath=>({scheme:'file',authority:'',fsPath});
test('commands and configuration are local, explicit and machine scoped',()=>{
  for(const menu of ['explorer/context','editor/title/context','editor/title']){
    const [item]=manifest.contributes.menus[menu];
    assert.equal(item.command,'rillmark.openFile');
    assert.match(item.when,/resourceScheme == file/);
  }
  assert.deepEqual(manifest.activationEvents,['onCommand:rillmark.openFile']);
  for(const option of Object.values(manifest.contributes.configuration.properties))
    assert.equal(option.scope,'machine');
  assert.equal(manifest.capabilities.untrustedWorkspaces.supported,false);
});
test('case-insensitive file extensions and local paths on each OS',async()=>{
  const file='/笔记/一 二#3.MD';
  assert.equal(filePath(uri(file),['.md'],'darwin'),file);
  assert.equal(filePath(uri('/home/u/写作.mdx'),['MDX'],'linux'),'/home/u/写作.mdx');
  assert.equal(filePath(uri('C:\\示例\\笔记.txt'),['txt'],'win32'),'C:\\示例\\笔记.txt');
  for(const resource of [null,{},uri('bad.md'),uri('/tmp/no.exe'),{...uri(file),authority:'sample'},
    {scheme:'vscode-remote',fsPath:file},{scheme:'untitled',fsPath:file}]) {
    assert.throws(()=>filePath(resource,['md'],'linux'));
  }
  assert.throws(()=>filePath(uri('\\\\server\\doc.md'),['md'],'win32'));
  assert.throws(()=>filePath(uri('C:\\doc:stream.md'),['md'],'win32'));
  assert.throws(()=>filePath(uri(file),['*'],'darwin'));
  assert.deepEqual(await plan('',file,'darwin','/home/test',{},async app=>app==='/Applications/Rillmark.app/Contents/MacOS/Rillmark'),
    {program:'/usr/bin/open',args:['-a','/Applications/Rillmark.app',file],wait:true});
  const windows='C:\\Program Files\\Rillmark\\Rillmark.exe';
  const doc='D:\\笔记\\a & b.md';
  assert.deepEqual(await plan('',doc,'win32','',{ProgramFiles:'C:\\Program Files'},async app=>app===windows),
    {program:windows,args:[doc],wait:false});
  assert.equal((await plan('',doc,'win32','',{LOCALAPPDATA:'C:\\Local'},async()=>true)).program,
    'C:\\Local\\Programs\\Rillmark\\Rillmark.exe');
  assert.equal((await plan('',file,'linux','/home/test',{},async app=>app==='/usr/bin/rillmark')).program,'/usr/bin/rillmark');
  await assert.rejects(plan('',file,'darwin','/home/test',{},async()=>false),/找不到/);
  await assert.rejects(plan('./Rillmark',file,'linux'),/绝对路径/);
  await assert.rejects(plan('C:\\bin\\tool.cmd',doc,'win32'),/可执行文件/);
});
test('commands target the clicked tab, never save implicitly and pass one literal argument',
  {skip:process.platform==='win32',timeout:15000},async()=>{
  const dir=await mkdtemp(join(tmpdir(),'rillmark-extension-'));
  try{
    const bin=join(dir,'Rillmark'),target=join(dir,'文件 $HOME "单双" $(echo x) &.md');
    const output=join(dir,'args.txt');
    await writeFile(bin,'#!/bin/sh\nprintf "%s\\n" "$#" "$1" >"$(dirname "$0")/args.txt"\n',{mode:0o700});
    await writeFile(target,'磁盘原文');
    const dirty={uri:uri(target),isDirty:true,save:async()=>false};
    const messages=[],calls=[];
    const api={
      workspace:{isTrusted:true,textDocuments:[dirty],getConfiguration:()=>({
        inspect:key=>({globalValue:key==='executable'?bin:undefined,workspaceValue:'untrusted'})
      })},
      window:{activeTextEditor:{document:{uri:uri(join(dir,'other.md'))}},
        showErrorMessage:async text=>messages.push(text),showWarningMessage:async()=>undefined}
    };
    const capture=async task=>calls.push(task);
    assert.equal(await open(api,dirty.uri,capture),false);
    api.window.showWarningMessage=async()=> '保存后打开';
    assert.equal(await open(api,dirty.uri,capture),false);
    assert.match(messages.at(-1),/未保存/);
    assert.deepEqual(calls,[]);
    api.window.showWarningMessage=async()=> '打开磁盘版本';
    // The application returns on spawn. Let this test alone observe the
    // helper's exit before reading its output, even on a busy build host.
    let helper,closed;
    function observe(...args){
      helper=spawn(...args);
      closed=once(helper,'close');
      return helper;
    }
    assert.equal(await open(api,dirty.uri,task=>launch(task,observe)),true);
    helper.ref();
    assert.deepEqual(await closed,[0,null]);
    const result=await readFile(output,'utf8');
    assert.equal(result,'1\n'+target+'\n');
    assert.equal(await readFile(target,'utf8'),'磁盘原文');
    assert.equal(dirty.isDirty,true);
    api.window.activeTextEditor.document=dirty;
    api.window.showWarningMessage=async()=> '保存后打开';
    dirty.save=async()=>{dirty.isDirty=false;return true;};
    assert.equal(await open(api,undefined,capture),true);
    assert.deepEqual(calls,[{program:bin,args:[target],wait:false}]);
    api.workspace.isTrusted=false;
    assert.equal(await open(api,dirty.uri,capture),false);
    assert.match(messages.at(-1),/可信/);
    api.workspace.isTrusted=true;
    assert.equal(await open(api,uri(join(dir,'missing.md')),capture),false);
    assert.match(messages.at(-1),/不存在/);
    await assert.rejects(launch({program:join(dir,'missing'),args:[target],wait:false}),/无法启动/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
