// This is a deliberately small grammar, not a CSS sanitizer. No user file
// or user selector is given to a browser parser. Rebuild every accepted
// declaration from a closed vocabulary and canonical, bounded CSS values.
const localThemeRules=(()=>{
  const blocks=['p','h1','h2','h3','h4','h5','h6','blockquote','pre','ul','ol','table'];
  const nested=new Map([['code','pre code'],['pre code','pre code'],['th','table th'],['td','table td'],
    ['table th','table th'],['table td','table td']]);
  const fonts=['serif','sans-serif','system-ui','monospace','Georgia','Charter','Arial','Helvetica',
    'Times New Roman','Songti SC','STSong','PingFang SC','SimSun','Noto Serif CJK SC','Noto Sans CJK SC',
    'Microsoft YaHei','Consolas','Menlo','SFMono-Regular'];
  const names=new Map([['black','#000000'],['white','#ffffff'],['navy','#000080'],['teal','#008080']]);
  function color(raw) {
    const value=raw.toLowerCase();
    if (/^#[a-f0-9]{6}$/.test(value)) return value;
    if (/^#[a-f0-9]{3}$/.test(value)) return '#'+Array.from(value.slice(1),c=>c+c).join('');
    return names.get(value);
  }
  function scalar(raw,min,max,suffix='') {
    if (!raw.endsWith(suffix)) return;
    const number=raw.slice(0,raw.length-suffix.length);
    if (!/^(?:\d{1,4}(?:\.\d{1,3})?|\.\d{1,3})$/.test(number)) return;
    const value=Number(number);
    if (value>=min&&value<=max) return String(value)+suffix;
  }
  function property(key,value,aliases,exporting) {
    switch(key) {
      case 'color':case 'background-color':case 'border-color':return color(value);
      case 'font-family':{
        const list=value.split(',').map(part=>{
          const name=part.trim().replace(/^"([^"]+)"$|^'([^']+)'$/,'$1$2').toLowerCase();
          if(aliases?.has(name))return exporting?null:aliases.get(name);
          return fonts.find(n=>n.toLowerCase()===name);
        });
        if(list.length<=6&&list.every(item=>item!==undefined))
          return list.filter(Boolean).map(n=>n.includes(' ')?'"'+n+'"':n).join(',')||'sans-serif';
        return;
      }
      case 'font-size':return scalar(value,12,44,'px')||scalar(value,.85,2.5,'em');
      case 'line-height':return scalar(value,1.2,2.5);
      case 'font-weight':return /^(?:normal|bold|[3-8]00)$/.test(value)?value:undefined;
      case 'font-style':return /^(?:normal|italic)$/.test(value)?value:undefined;
      case 'text-align':return /^(?:left|right|center|start|end|justify)$/.test(value)?value:undefined;
      case 'letter-spacing':return scalar(value,0,.12,'em')||scalar(value,0,2,'px');
      case 'margin-top':case 'margin-bottom':return value==='0'?'0':scalar(value,0,2,'em')||scalar(value,0,48,'px');
      case '--heading-number-style':
        return /^(?:decimal|decimal-leading-zero|(?:lower|upper)-(?:roman|alpha))$/.test(value)?value:undefined;
      case '--heading-number-prefix':case '--heading-number-suffix':
        // Output as text, never splice arbitrary strings into a CSS selector.
        return /^(["'])[\p{L}\p{N} .·、。，【】（）章—–-]{0,16}\1$/u.test(value)?value.slice(1,-1):undefined;
      case '--focus-opacity':return scalar(value,.15,1);
      case 'max-width':return scalar(value,480,1200,'px');
    }
  }
  function select(part) {
    const key=part.trim().toLowerCase().replace(/\s+/g,' ').replace(/^(?:body )?#write /,'');
    if (['#write','body','article','body #write'].includes(key)) return '*';
    return blocks.includes(key)?key:nested.get(key);
  }
  function parse(input,aliases,exporting=false,hasBitmap=false,book=false) {
    if (typeof input!=='string'||input.length>65536) throw Error('每个样式文件最大 64 KiB');
    // Recognize the common focus-mode rule as a whole before rejecting
    // general pseudo-classes and functions. Only the number is retained.
    const text=input.replace(/\/\*[\s\S]*?\*\//g,' ').trim().replace(
      /(^|\})\s*(?:body)?\.on-focus-mode\s+#write\s*>\s*\*:not\(\.md-focus\)\s*\{\s*opacity\s*:\s*([.\d]+)\s*;?\s*\}/gi,
      (_,prev,alpha)=>prev+'#write{--focus-opacity:'+alpha+'}');
    if (!text || /[@\\!()[\]<>\/\0]/.test(text)) throw Error('只允许静态排版规则，不支持外部资源、函数或特殊指令');
    const pattern=/\s*([^{}]+)\{([^{}]*)\}/gy;
    const rules=[];
    let at=0;
    while (at<text.length) {
      const rule=pattern.exec(text);
      if (!rule||rules.length>=120) throw Error('样式语法无效或超过 120 条规则');
      at=pattern.lastIndex;
      const targets=rule[1].split(',').map(select);
      if (targets.length>16||targets.some(t=>!t)) throw Error('只支持文稿选择器，如 #write、h1、p、pre code、th');
      const entries=new Map();
      for(const raw of rule[2].split(';')) {
        if (!raw.trim()) continue;
        if (raw.length>512) throw Error('单条样式声明最多 512 个字符');
        const pair=/^\s*([a-z-]+)\s*:\s*([^:]+?)\s*$/i.exec(raw);
        if (!pair) throw Error('样式声明格式无效');
        const name=pair[1].toLowerCase();
        const key=name==='background'?(pair[2]==='none'?'background-image':'background-color'):name;
        if(['background-image','background-size','background-position','background-repeat'].includes(key)){
          const value=pair[2];
          if(targets.some(t=>t!=='*')||!({
            'background-image':value==='none'||hasBitmap&&value==='local',
            'background-size':['auto','cover','contain'].includes(value),
            'background-position':['center','top','bottom','left','right'].includes(value),
            'background-repeat':['repeat','no-repeat','repeat-x','repeat-y'].includes(value)
          })[key])throw Error('背景图仅支持正文根级的本地图片和预设布局');
          entries.set(key,value);continue;
        }
        const value=book&&key==='text-indent'?(pair[2]==='0'?'0':scalar(pair[2],0,4,'em')):
          property(key,pair[2],aliases,exporting);
        if (value===undefined||(key==='max-width'||key.startsWith('--'))&&targets.some(t=>t!=='*'))
          throw Error('不支持属性或数值超出允许范围 · '+name.slice(0,32));
        if(name==='background'&&targets.every(t=>t==='*'))entries.set('background-image','none');
        entries.set(key,value);
      }
      if (entries.size) rules.push({targets,entries});
      else throw Error('不支持空样式块');
    }
    return rules;
  }
  function parseBook(input){
    let units=0;
    return parse(input,null,true,false,true).map(({targets,entries})=>{
      // The general parser records a solid root background as two entries.
      if(entries.get('background-image')==='none'&&entries.has('background-color'))
        entries.delete('background-image');
      for(const key of entries.keys()){
        if(key.startsWith('--')||key==='max-width'||/^background-(?!color$)/.test(key))
          throw Error('电子书不支持该属性 · '+key);
      }
      const tags=targets.map(target=>target==='*'?'body':target);
      units+=tags.join(',').length+3;
      for(const [key,value] of entries)units+=key.length+value.length+2;
      if(units>65536)throw Error('标准化后的排版规则超过 64 KiB');
      return {targets:tags,entries:[...entries]};
    });
  }
  function luminance(hex) {
    return [1,3,5].reduce((total,pos,i)=>{
      const c=parseInt(hex.slice(pos,pos+2),16)/255;
      return total+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
    },0);
  }
  function contrast(fg,bg) {
    const x=luminance(fg)+.05,y=luminance(bg)+.05;
    return Math.max(x,y)/Math.min(x,y);
  }
  function compile(texts,output='editor') {
    const printing=output==='print';
    const article=output==='article'||printing;
    const rules=new Map();
    const numbering={};
    const backdrop={size:'cover',position:'center',repeat:'no-repeat'};
    let width,focus,adjusted=false;
    for (const [slot,source] of texts.entries()) for (const {targets,entries} of
      parse(typeof source==='string'?source:source.text,themeFonts.names(source.faces,slot),article,!!source.background)) {
      // Keep resource metadata out of generated declarations, including
      // the user's explicit "export my local CSS" projection.
      for(const key of ['image','size','position','repeat']){
        const name='background-'+key;
        if(!entries.has(name))continue;
        if(!article)backdrop[key]=key==='image'?
          (entries.get(name)==='local'?source.background:null):entries.get(name);
        entries.delete(name);
      }
      for (const target of targets) for (const tag of target==='*'?blocks:[target]) {
        if (!rules.has(tag)) rules.set(tag,new Map());
        for (const [key,value] of entries) {
          if (key==='max-width') width=value;
          else if (key==='--focus-opacity') focus=value;
          else if(key.startsWith('--heading-number-'))numbering[key.slice('--heading-number-'.length)]=value;
          else rules.get(tag).set(key,value);
        }
      }
    }
    const palette=getComputedStyle(document.documentElement);
    const base=key=>color(palette.getPropertyValue('--theme-'+key).trim());
    const css=[];
    if (focus&&!article) css.push('#paper{--rm-focus-opacity:'+focus+'}');
    // In print the usable width is the sheet minus physical margins.
    if (width&&!printing) css.push(article?
      'body>article{max-width:'+width+'}body.with-outline>article{max-width:calc('+width+' + 10vw)}':
      ':root[data-theme] #paper:has(> .block,> .flow-run > .block:not(.source)){width:min(100% - var(--page-inset,64px),'+width+');max-width:100%}');
    for (const [tag,entries] of rules) {
      if (!entries.size) continue;
      if (entries.has('color')||entries.has('background-color')) {
        const column=tag==='table'||tag==='table td';
        const fallback=tag.startsWith('pre')?'tint':tag==='table th'?'wash':'paper';
        const back=entries.get('background-color')||base(fallback);
        const fore=entries.get('color')||base('ink');
        // Keep user-chosen foreground colors on the exact backing color
        // used in the contrast calculation, even over a dark photograph.
        if(backdrop.image&&entries.has('color'))entries.set('background-color',back);
        if (contrast(fore,back)<4.5||column&&!entries.has('background-color')&&contrast(fore,base('tint'))<4.5) {
          entries.set('color',contrast('#000000',back)>=4.5?'#000000':'#ffffff');
          adjusted=true;
        }
      }
      const declarations=Array.from(entries,([key,value])=>key+':'+value).join(';');
      // Export styles only target direct article blocks, never the app,
      // cover, outline or printed headers and footers.
      const root=printing?'#print-document>':article?'body>article:not([hidden])>':'#paper .block:not(.editing,.source)>';
      css.push(root+tag+'{'+declarations+'}');
    }
    const background=backdrop.image?backdrop:null;
    const media=printing?'print':'screen';
    return {numbering,css:css.length?'@media '+media+'{\n'+css.join('\n')+'\n}':'',adjusted,background};
  }
  return {parse,parseBook,compile};
})();
