// Apply the saved appearance before the first render. Storage may be unavailable
// in a private window, a local file, or an ephemeral desktop WebView.
const addThemeControls = (() => {
  const root = document.documentElement;
  function preference(name, choices, apply) {
    const key = 'rillmark.' + name;
    let selected = choices[0][0];
    try {
      const saved = localStorage.getItem(key);
      if (choices.some(([value]) => value === saved)) selected = saved;
    } catch { /* keep the session default */ }
    apply(selected);

    return (panel,label) => {
      const row = document.createElement('section');
      row.className = 'theme-options';
      row.setAttribute('role','group');
      row.setAttribute('aria-label',label);
      const heading = document.createElement('span');
      heading.textContent = label;
      row.append(heading);
      for (const [value,title,hint] of choices) {
        const option = document.createElement('button');
        option.type = 'button';
        option.textContent = title;
        if (hint) option.title=hint;
        option.id = name + '-' + value;
        option.setAttribute('aria-pressed',String(value === selected));
        option.onclick = () => {
          if (selected === value) return;
          selected = value;
          for (const el of row.querySelectorAll('button')) {
            el.setAttribute('aria-pressed',String(el === option));
          }
          apply(value);
          try { localStorage.setItem(key,value); }
          catch { notify('当前环境无法保存外观设置，本次使用期间有效'); }
        };
        row.append(option);
      }
      panel.append(row);
      return row;
    };
  }

  const system = matchMedia('(prefers-color-scheme: dark)');
  const lightTheme=themePacks.create(preference,'light');
  const darkTheme=themePacks.create(preference,'dark');
  let appearance;
  function updatePalette() {
    themePacks.apply(appearance === 'system' ? (system.matches ? 'dark' : 'light') : appearance);
  }
  const colour = preference('appearance',[
    ['system','跟随系统'],['light','浅色'],['dark','深色']
  ], value => {
    appearance = value;
    updatePalette();
  });
  system.addEventListener('change',updatePalette);

  // Changing the measure can rewrap the first visible paragraph. Preserve the
  // visible fraction of that paragraph without rebuilding the live textarea.
  function preserveLayout(change) {
    if (!blocks.length) {change();return;}
    const pane=scrollPane.getBoundingClientRect();
    const anchor=blocks.find(b=>{
      const rect=b.node.getBoundingClientRect();
      return rect.bottom>pane.top && rect.top<pane.bottom;
    })?.node;
    const before=anchor?.getBoundingClientRect();
    const top=scrollPane.scrollTop;
    change();
    if (active?.field && !state.raw) resize(active.field);
    flow.remeasure();
    if (!top) scrollPane.scrollTop=0;
    else if (anchor?.isConnected) {
      const after=anchor.getBoundingClientRect();
      const offset=before.top-pane.top;
      const target=offset<0 && before.height ? offset*after.height/before.height : offset;
      scrollPane.scrollTop+=after.top-pane.top-target;
    }
  }
  function reflow(name,value) {
    preserveLayout(()=>{root.dataset[name]=value;});
  }
  const reading = preference('reading',[
    ['sans','无衬线'],['serif','衬线'],['chinese','中文阅读']
  ], value=>reflow('reading',value));
  const numbering=preference('numbering',[
    ['off','关闭'],['tree','层级','按实际章节层级编号，例如 1.2.1'],['linear','连续','按出现次序编号，忽略标题级别']
  ],value=>preserveLayout(()=>sectionNumbers.set(value)));
  const layout=[
    ['measure','版心',[
      ['auto','默认','最大 800 px，中文阅读最多 38 字宽'],['narrow','窄版','最大 640 px'],['wide','宽版','最大 1040 px']
    ]],
    ['leading','行距',[
      ['auto','默认','1.75 倍，中文阅读为 1.95 倍'],['tight','紧凑','1.5 倍'],['loose','舒展','2.1 倍']
    ]],
    ['spacing','段距',[
      ['auto','默认','1 倍字号'],['tight','紧凑','0.55 倍字号'],['loose','舒展','1.5 倍字号']
    ]]
  ].map(([name,label,choices])=>{
    const mount=preference(name,choices,value=>reflow(name,value));
    return panel=>mount(panel,label).classList.add('text-layout');
  });

  return (panel,closeMenu) => {
    colour(panel,'外观');
    lightTheme(panel);
    darkTheme(panel);
    mountThemeLibrary(panel,closeMenu,preserveLayout);
    reading(panel,'正文排版');
    layout.forEach(mount=>mount(panel));
    numbering(panel,'标题').classList.add('text-layout');
  };
})();
