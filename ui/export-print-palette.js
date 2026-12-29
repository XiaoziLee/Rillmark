// Apply print colors only to the isolated projection and page boxes.
// The default paper stays white, regardless of the screen appearance.
function printPalette(mode){
  if(mode==='light')return {css:'',muted:'#555'};
  const root=document.documentElement;
  const dark=mode==='dark'||root.dataset.palette==='dark';
  const colors=dark?
    {ink:'#e2e5e6',muted:'#abb3b5',paper:'#202223',line:'#4a5052',tint:'#2c3031',accent:'#83cfba',wash:'#214138'}:
    {ink:'#303234',muted:'#61696d',paper:'#ffffff',line:'#e0e5e4',tint:'#f5f7f7',accent:'#217464',wash:'#e7f3ef'};
  if(mode==='reader')for(const key of Object.keys(colors)){
    // Only read the editor's built-in palette, never document styles.
    const value=root.style.getPropertyValue('--theme-'+key).trim();
    if(/^#[\da-f]{6}$/i.test(value))colors[key]=value;
  }
  const vars=Object.entries(colors).map(([key,value])=>'--'+key+':'+value).join(';');
  const css=[
    '@page{background-color:'+colors.paper+'}',
    ':root,body.print-ready,#print-document{'+vars+';color-scheme:'+(dark?'dark':'light')+
      ';background-color:'+colors.paper+';color:'+colors.ink+';print-color-adjust:exact;-webkit-print-color-adjust:exact}',
    '#print-document th{background:var(--wash)}',
    '#print-document>svg{background:#fff;border-radius:4px}',
    dark?[
      '#print-document .markdown-alert-note{--notice:#78b9ff}',
      '#print-document .markdown-alert-tip{--notice:#6ad49c}',
      '#print-document .markdown-alert-important{--notice:#c6a3ff}',
      '#print-document .markdown-alert-warning{--notice:#f6c45e}',
      '#print-document .markdown-alert-caution{--notice:#ff8f98}',
      '#print-document pre .syntax-keyword{color:#f8a7c4}',
      '#print-document pre .syntax-string{color:#95d8ac}',
      '#print-document pre .syntax-comment{color:#a5b1b9}',
      '#print-document pre :is(.syntax-number,.syntax-literal){color:#f2b788}',
      '#print-document pre .syntax-call{color:#c6b0fa}',
      '#print-document pre .syntax-key{color:#92caf5}'
    ].join(''):''
  ].join('');
  return {css,muted:colors.muted};
}
