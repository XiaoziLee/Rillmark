'use strict';
const fs=require('node:fs/promises');
const {filePath,plan,launch}=require('./launch');
const settings=require('./package.json').contributes.configuration.properties;

function userSetting(vscode,name) {
  const option=vscode.workspace.getConfiguration('rillmark').inspect(name);
  // Never treat a setting checked into someone else's repository as a
  // launch target, even when the folder is already trusted by the host.
  return option?.globalValue??settings['rillmark.'+name].default;
}

async function open(vscode,resource,run=launch) {
  const {window,workspace}=vscode;
  try {
    if (!workspace.isTrusted) throw Error('请在可信的本地工作区中使用此命令。');
    const uri=resource===undefined?window.activeTextEditor?.document.uri:resource;
    const file=filePath(uri,userSetting(vscode,'extensions'));
    const task=await plan(userSetting(vscode,'executable'),file);
    const doc=workspace.textDocuments.find(d=>d.uri.scheme==='file'&&d.uri.fsPath===file);
    if (doc?.isDirty) {
      const save='保存后打开',disk='打开磁盘版本';
      const pick=await window.showWarningMessage('该文稿有未保存的修改。',{modal:true},save,disk);
      if (pick===save) {
        if (!await doc.save()||doc.isDirty||doc.uri.fsPath!==file)
          throw Error('未保存当前修改，已取消打开。');
      } else if (pick!==disk) return false;
    }
    const stat=await fs.stat(file).catch(()=>null);
    if (!stat?.isFile()) throw Error('文件不存在或已移动，请重新选择文稿。');
    await run(task);
    return true;
  } catch (error) {
    await window.showErrorMessage(error.message||'无法打开本地文稿。');
    return false;
  }
}

function activate(context) {
  const vscode=require('vscode');
  context.subscriptions.push(vscode.commands.registerCommand('rillmark.openFile',uri=>open(vscode,uri)));
}
module.exports={activate,open};
