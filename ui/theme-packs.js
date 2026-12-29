// Only these bundled color tokens are applied. A stored preference selects
// an ID, never a path, arbitrary CSS, or a resource supplied by the document.
const themePacks=(()=>{
  function pack(id,title,ink,muted,paper,line,tint,accent,wash) {
    return {id,title,colors:{ink,muted,paper,line,tint,accent,wash}};
  }
  const themes={
    light:[
      pack('white','素白','#303234','#61696d','#ffffff','#e0e5e4','#f5f7f7','#217464','#e7f3ef'),
      pack('paper','暖纸','#392f26','#706050','#fbf6eb','#ddd1bb','#f3ebdc','#865114','#f2e3c9'),
      pack('mint','青瓷','#203739','#50676a','#f1faf7','#cddfda','#e4f1ed','#12655d','#cfeae2')
    ],
    dark:[
      pack('ink','墨黑','#e2e5e6','#abb3b5','#202223','#393d3e','#2c3031','#83cfba','#214138'),
      pack('wood','栗木','#f4e6d1','#c5b7ab','#28211d','#504338','#382e27','#f4c087','#59412a'),
      pack('ocean','深海','#e1ecfc','#afc4db','#162131','#35485e','#223147','#91caff','#244764')
    ]
  };
  const selected={light:themes.light[0],dark:themes.dark[0]};
  const root=document.documentElement;
  function apply(mode) {
    const {id,colors}=selected[mode];
    root.dataset.palette=mode;
    if (root.dataset.theme===id) return;
    root.dataset.theme=id;
    for (const [key,value] of Object.entries(colors)) root.style.setProperty('--theme-'+key,value);
    root.dispatchEvent(new Event('reader-theme-change'));
  }
  function create(preference,mode) {
    const packs=themes[mode],label=mode==='light'?'浅色主题':'深色主题';
    const mount=preference('theme-'+mode,packs.map(t=>[t.id,t.title]),id=>{
      selected[mode]=packs.find(t=>t.id===id)||packs[0];
      if (root.dataset.palette===mode) apply(mode);
    });
    return panel=>{
      const row=mount(panel,label);
      row.classList.add('theme-packs');
      row.dataset.mode=mode;
      const current=document.createElement('small');
      current.textContent='使用中';
      row.firstChild.append(current);
      row.querySelectorAll('button').forEach((button,i)=>{
        const {title,colors}=packs[i];
        button.title=label+' · '+title;
        button.style.setProperty('--sample',colors.paper);
        button.style.setProperty('--sample-accent',colors.accent);
      });
    };
  }
  function exportCSS() {
    // Project only known preset values, not the live DOM, inline CSS or an
    // arbitrary setting from localStorage. Leave the print media rules alone.
    const {palette,measure,reading,leading,spacing}=root.dataset;
    const dark=palette==='dark';
    const {ink,muted,paper,line,tint,accent,wash}=selected[dark?'dark':'light'].colors;
    const width=measure==='wide'?'1040px':measure==='narrow'?'640px':reading==='chinese'?'38em':'800px';
    const height=leading==='tight'?1.5:leading==='loose'?2.1:reading==='chinese'?1.95:1.75;
    const gap=spacing==='tight'?0.55:spacing==='loose'?1.5:1;
    return [
      '@media screen{',
      'body{color-scheme:'+(dark?'dark':'light')+';background:'+paper+';color:'+ink+';line-height:'+height+'}',
      'article{max-width:'+width+'}body.with-outline article{max-width:calc('+width+' + 10vw)}',
      'article>:is(p,ul,ol,pre,blockquote,table){margin-bottom:'+gap+'em}',
      'a{color:'+accent+'}input{accent-color:'+accent+'}',
      'blockquote:not(.markdown-alert){border-left-color:'+accent+';color:'+muted+'}',
      '.image-missing{color:'+muted+'}hr{background:'+line+'}',
      'h1,h2,kbd,td,th,aside.footnote{border-color:'+line+'}',
      'pre,code,kbd,tbody tr:nth-child(even){background:'+tint+'}th{background:'+wash+'}',
      'blockquote.markdown-alert{background:color-mix(in srgb,var(--notice) 6%,'+paper+')}',
      dark?'.markdown-alert-note{--notice:#78b9ff}.markdown-alert-tip{--notice:#6ad49c}'+
        '.markdown-alert-important{--notice:#c6a3ff}.markdown-alert-warning{--notice:#f6c45e}'+
        '.markdown-alert-caution{--notice:#ff8f98}':'',
      '}'
    ].join('\n');
  }
  return {create,apply,exportCSS};
})();
