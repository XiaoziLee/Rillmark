// Examples are local to this dialog. They share the Markdown renderer but
// never call editor mount hooks, document history or image/file resolvers.
const editorGuide=(()=>{
  const common=[
    ['start','开始写作','在同一页编辑和阅读',[
      '点一段文字就能编辑它的 Markdown。按 Esc 查看排版，点工具栏的“源码”查看完整标记。',
      '在空行输入井号和空格写标题，输入短横线和空格写列表。按回车续写，在空列表项再按回车退出。',
      '按 ⌘, 或 Ctrl+, 打开设置，搜索“公式”“配对”或“图片”。按 F1 打开此页。',
      '下方的练习不会改动你的文稿。关闭帮助后练习内容会清空。'
    ],'## 今天的记录\n\n一段 **重点** 和 *补充*。\n\n- [x] 阅读\n- [ ] 写作'],
    ['markdown','Markdown','常用标记',[
      '用两个星号标记粗体，一个星号标记斜体。行内代码用反引号包围，代码块用三个反引号或三个波浪号围住。',
      '用方括号写链接文字，紧接圆括号写地址。图片的方括号前多一个感叹号。',
      '高亮、上下标和标点转换在设置的 Markdown 分类中单独开启。'
    ],'这是 **粗体** 和 ~~删除线~~，还有 `Rust`。\n\n> 引用中的 *斜体*\n\n~~~rust\nlet n = 42;\n~~~'],
    ['formula','数学公式','从一行公式开始',[
      '在空行输入两个美元符再按回车。输入 LaTeX 后，按 Ctrl+Enter 或 ⌘+Enter 结束编辑。',
      '行内公式要先开启。下方练习始终开启行内公式与全部编号，试着把分母的 2 改成 3。',
      '在正文中点已解析的引用可跳到对应公式，按 Alt + ← 返回。'
    ],'令 $x>0$，见式 $\\eqref{area}$。\n\n$$\n\\int_0^x t\\,dt = \\frac{x^2}{2}\\label{area}\n$$'],
    ['table','表格','对齐和编辑单元格',[
      '表头下方的一行定义各列对齐方式。冒号放右侧表示右对齐，放两侧表示居中。',
      '点正文中的单元格开始编辑。按 Tab 进入下一格，Shift+Tab 返回上一格。单元格内要写竖线时，在竖线前加反斜线。',
      '长表可跨区段选择数据。Delete 清空单元格，⌘/Ctrl+Shift+Backspace 确认后删除整行。'
    ],'| 观测值 | 单位 | 读数 |\n| :--- | :---: | ---: |\n| 距离 | m | 12 |\n| 时间 | s | 3 |\n| 速度 | m/s | $12/3$ |'],
    ['picture','图片与图表','插入图片和绘制图表',[
      '用下方格式指定图片说明和相对路径。练习区不读取磁盘图片，也不请求网络图片。',
      '在正文中可用图片按钮选取文件，在设置的图片页调整路径。分享文稿时请一并提供相对路径指向的文件。',
      '用 mermaid 围栏写流程图。支持的语法会在图表预览开启时显示。'
    ],'![示意图](images/demo.png)\n\n~~~mermaid\ngraph LR\nA[记录] --> B[整理]\nB --> C[分享]\n~~~'],
    ['large','大文件','连续滚动与保存',[
      '打开长稿后直接滚动。当前窗口周围的内容按需读取，远处的代码、表格或公式会在后台扫描后更新。',
      '大纲可按标题定位，查找可跳到远处的原文。修改后可返回原段继续编辑。',
      '长稿用分块 HTML 导出。按章打印时请输入标题片段，或输入 # 和标题序号。'
    ]],
    ['export','导出','选择适合的输出',[
      'HTML 适合离线阅读。打开 HTML 导出设置，可保存主题与大纲预设。打印与 PDF 设置可保存纸张、版心和配色。',
      '普通稿可导出 PNG 或 JPEG。预设可记住宽度、字号和倍率。图片过长时请减小倍率。',
      '桌面版的更多格式需要本机 Pandoc。Word 和 EPUB 可嵌入支持的图表。EPUB 封面需在导出时单独选择。'
    ]],
    ['privacy','隐私与工具','哪些内容会离开设备',[
      '日常输入和排版使用内置 Rust 模块。预览网络图片会访问图片所在的网站，网络搜索会把选中的查询交给浏览器。',
      '使用图床会把图片交给配置的服务或本地上传工具。打开自动上传前请检查工具与目标位置，撤销正文无法删除已上传的文件。',
      '桌面转换会把所选内容交给本机 Pandoc。拼写、听写与分享受操作系统和所选服务的设置控制。',
      '设置、最近访问记录和恢复草稿可能保留在当前设备。可在最近使用中暂停记录。分享导出文件前请核对作者、路径、图片和批注。'
    ]],
    ['about','关于','Rillmark',[
      '本地 Markdown 编辑器。桌面程序使用 Rust 和系统 WebView，离线网页内置 WebAssembly 模块。',
      '内置公式字体为 Latin Modern Math。第三方组件与许可见发行包中的 THIRD-PARTY-NOTICES.txt。'
    ]]
  ];
  function macKeys(page){
    const groups=[
      ['开始一段',[
        ['### 空格','写三级标题。回车收起井号并另起正文。点回标题，在首字前退格取消标题。'],
        ['⌘1–6','设置标题级别。⌘0 改回正文。'],
        ['⌘= / ⌘-','标题提升或降低一级。加按 Shift 键可缩放文稿。'],
        ['> 空格','写引用。回车续写，空引用再回车退出一层。'],
        ['- [ ] 空格','写任务。Tab 缩进，⇧Tab 减少缩进。'],
        ['⌘] / ⌘[','列表项缩进或减少缩进，续行和子项一起移动。'],
        ['⌘⌥Q','切换引用。'],
        ['⌘⌥O','切换有序列表。','Mod+Alt+KeyO'],
        ['⌘⌥U','切换无序列表。'],
        ['⌘⌥X','切换任务列表。','Mod+Alt+KeyX'],
        ['⌃X','切换任务完成状态。在任务的续行中也能勾选。']
      ]],
      ['编辑文字',[
        ['⌘B / ⌘I','给光标处的词加粗或倾斜。再按一次取消。'],
        ['⌘K','给光标处的词或选区加链接。在链接文字中再按一次可移除链接。'],
        ['Tab','在正文中插入制表符。可在「设置 → 编辑器 → 智能 Tab」开启跳出行内格式或跳过右括号。'],
        ['⌘D','选中光标处的词。'],
        ['⌘⇧D','删除光标处的词。','Mod+Shift+KeyD'],
        ['⌘E','选中样式及标记，再按一次扩大到外层。在表格里选中单元格。'],
        ['⌘L','选中当前句子、结构中的一行或表格行。跳到行号用 Ctrl+L。'],
        ['⌘J','滚动后回到原来的选区或光标。'],
        ['⌘⇧`','切换行内代码。'],
        ['⌃⇧`','切换删除线。']
      ]],
      ['插入内容',[
        ['⌘⌥T','选择表格行列数。也可以输入 |物体|速度| 后回车。'],
        ['⌘⌥B','插入公式块。也可以输入 $$ 后回车。⌘回车结束编辑。','Mod+Alt+KeyB'],
        ['⌘⌥C','插入代码块。也可以输入三个反引号后回车。'],
        ['⌃⌘I','按地址插入图片。先选中文字可用作图片说明。']
      ]]
    ];
    for(const [name,rows] of groups){
      const h=document.createElement('h3'),list=document.createElement('dl');
      h.textContent=name;list.className='mac-keys';
      for(const [combo,label,chord] of rows){
        const dt=document.createElement('dt'),key=document.createElement('kbd'),dd=document.createElement('dd');
        key.textContent=combo;dt.append(key);
        dd.textContent=chord&&shortcutEditor.taken(chord)?'此组合键已分配给自定义命令。':label;
        list.append(dt,dd);
      }
      page.append(h,list);
    }
  }
  let dialog;
  function open(section='start'){
    if(dialog||composing||pageBusy||switching||$('dialog[open]'))return;
    const topics=common.slice();
    if(desktop&&window.__rillMac===true)topics.splice(1,0,['keys','写作快捷键','Mac 写作快捷键',[]]);
    const previous=document.activeElement;
    const view=dialog=document.createElement('dialog');
    view.id='guide';view.setAttribute('aria-label','Rillmark 帮助');
    view.innerHTML='<div class="guide-top"><strong>Rillmark 帮助</strong><button>完成</button></div>'+
      '<nav aria-label="帮助主题"></nav><div class="guide-page"></div>';
    const nav=view.querySelector('nav'),page=view.lastElementChild;
    const drafts=new Map();
    function show([id,name,title,paragraphs,sample]){
      for(const tab of nav.children)tab.setAttribute('aria-pressed',String(tab.dataset.page===id));
      const heading=document.createElement('h2');
      heading.textContent=title+(id==='about'?' '+$('meta[name=application-version]').content:'');
      page.replaceChildren(heading);
      for(const paragraph of paragraphs){
        const line=document.createElement('p');line.textContent=paragraph;page.append(line);
      }
      if(id==='keys')macKeys(page);
      if(sample){
        const panel=document.createElement('div');panel.className='guide-sample';
        panel.innerHTML='<div><label for="guide-source">试写 Markdown</label><button>重置示例</button></div>'+
          '<textarea id="guide-source" maxlength="4096" spellcheck="false"></textarea>'+
          '<div class="guide-preview" aria-label="示例排版"></div>';
        const field=panel.querySelector('textarea'),preview=panel.lastElementChild;
        const update=()=>{
          drafts.set(id,field.value);
          try{
            const rows=call({op:'render',text:field.value,inline:true,tags:'all'});
            preview.innerHTML=rows.map(row=>row.html).join('\n');
            projectDiagrams(preview);
            for(const link of preview.querySelectorAll('a'))link.removeAttribute('href');
            for(const control of preview.querySelectorAll('input'))control.disabled=true;
            for(const img of preview.querySelectorAll('img'))img.replaceWith(document.createTextNode(img.alt||'图片'));
          }catch{preview.textContent='暂时无法排版，请检查输入。'}
        };
        field.value=drafts.get(id)??sample;
        field.oninput=e=>{if(!e.isComposing)update()};
        field.oncompositionend=update;
        panel.querySelector('button').onclick=()=>{field.value=sample;update();field.focus()};
        page.append(panel);update();
      }
      page.scrollTop=0;
    }
    for(const topic of topics){
      const button=document.createElement('button');
      button.dataset.page=topic[0];button.textContent=topic[1];
      button.onclick=()=>show(topic);
      nav.append(button);
    }
    editorDismissal(view,view.querySelector('.guide-top button'),previous===active?.field?previous:null,
      ()=>{if(dialog===view)dialog=null});
    document.body.append(view);
    const topic=topics.find(row=>row[0]===section)??topics[0];
    show(topic);view.showModal();nav.querySelector('[aria-pressed=true]').focus();
  }
  hooks.key.push((e,key,mod)=>{
    if(key!=='f1'||e.altKey||mod||e.shiftKey)return false;
    e.preventDefault();if(!e.repeat)open();return true;
  });
  resetHooks.push(()=>dialog?.close());
  return {open};
})();
