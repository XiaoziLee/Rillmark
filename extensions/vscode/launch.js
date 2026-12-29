'use strict';
const {spawn}=require('node:child_process');
const {promises:fs,constants}=require('node:fs');
const {homedir}=require('node:os');
const {posix,win32}=require('node:path');

function local(path,platform) {
  if (typeof path!=='string'||!path||/[\0\r\n]/.test(path)) return false;
  return platform==='win32'?/^[a-z]:[\\/]/i.test(path)&&!path.slice(2).includes(':')
    :posix.isAbsolute(path)&&!path.startsWith('//');
}

function filePath(uri,extensions,platform=process.platform) {
  if (uri?.scheme!=='file'||uri.authority||!local(uri.fsPath,platform))
    throw Error('请选择已经保存的本地文稿，不支持远程地址或未命名标签页。');
  if (!Array.isArray(extensions)||!extensions.length||extensions.length>64||
      !extensions.every(x=>typeof x==='string'&&/^\.?[a-z0-9_-]{1,32}$/i.test(x)))
    throw Error('请检查用户设置中的 rillmark.extensions。');
  const path=platform==='win32'?win32:posix;
  const ext=path.extname(uri.fsPath).slice(1).toLowerCase();
  if (!extensions.some(x=>x.toLowerCase().replace(/^\./,'')===ext))
    throw Error('未启用此文件类型。可在用户设置 rillmark.extensions 中添加文本扩展名。');
  return uri.fsPath;
}

function locations(platform,home,env) {
  if (platform==='darwin') return ['/Applications/Rillmark.app',posix.join(home,'Applications/Rillmark.app')];
  if (platform==='win32') {
    return [[env.LOCALAPPDATA,'Programs'],[env.ProgramFiles,''],[env['ProgramFiles(x86)'],'']]
      .filter(([root])=>local(root,platform))
      .map(([root,sub])=>win32.join(root,sub,'Rillmark','Rillmark.exe'));
  }
  return ['/usr/bin/rillmark','/usr/local/bin/rillmark',posix.join(home,'.local/bin/rillmark'),'/opt/rillmark/rillmark'];
}

async function executable(path) {
  try {
    if (!(await fs.stat(path)).isFile()) return false;
    await fs.access(path,constants.X_OK);
    return true;
  } catch {return false;}
}

async function plan(configured,file,platform=process.platform,home=homedir(),env=process.env,exists=executable) {
  const paths=configured?[configured]:locations(platform,home,env);
  const path=platform==='win32'?win32:posix;
  for (const candidate of paths) {
    if (!local(candidate,platform)) throw Error('rillmark.executable 需要本机绝对路径，不接受命令或参数。');
    const app=path.normalize(candidate);
    if (platform==='darwin'&&app.toLowerCase().endsWith('.app')) {
      if (await exists(path.join(app,'Contents','MacOS','Rillmark')))
        return {program:'/usr/bin/open',args:['-a',app,file],wait:true};
    } else {
      const valid=platform==='win32'?/^rillmark(?:-native)?\.exe$/i:/^rillmark(?:-native)?$/i;
      if (!valid.test(path.basename(app))) throw Error('请选择 Rillmark 应用或可执行文件。');
      if (await exists(app)) return {program:app,args:[file],wait:false};
    }
  }
  throw Error('找不到 Rillmark。请安装桌面版，或在用户设置中填写 rillmark.executable。');
}

function launch({program,args,wait},start=spawn) {
  return new Promise((resolve,reject)=>{
    const child=start(program,args,{shell:false,stdio:'ignore',detached:!wait,cwd:homedir()});
    child.once('error',()=>reject(Error('无法启动 Rillmark，请检查程序路径及执行权限。')));
    if (wait) child.once('exit',code=>code===0?resolve():reject(Error('macOS 未能打开 Rillmark。')));
    else child.once('spawn',()=>{child.unref();resolve();});
  });
}

module.exports={filePath,plan,launch};
