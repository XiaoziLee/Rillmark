// Native spelling hints are opt-in. Never send a list of words or document
// text to a spelling service. Dictionary availability belongs to the host.
function spellingPanel(panel) {
  const key='rillmark.spelling';
  const languages=[
    ['auto','系统语言'],['zh-CN','简体中文'],['zh-TW','繁体中文'],
    ['en-US','英语（美）'],['en-GB','英语（英）'],['fr-FR','法语'],['de-DE','德语'],
    ['es-ES','西班牙语'],['it-IT','意大利语'],['pt-BR','葡萄牙语'],['ja-JP','日语'],['ko-KR','韩语']
  ];
  const allowed=id=>languages.some(([lang])=>lang===id);
  let enabled=false,language='auto';
  try {
    const saved=JSON.parse(localStorage.getItem(key));
    if (allowed(saved?.language)) {
      enabled=saved.enabled===true;
      language=saved.language;
    }
  } catch {}

  const group=document.createElement('section');
  group.id='spelling-options';
  group.className='theme-options';
  group.setAttribute('role','group');
  group.setAttribute('aria-label','正文拼写检查');
  group.innerHTML='<button type="button" id="spell-toggle" aria-describedby="spell-note">拼写检查</button>'+
    '<select id="spell-language" aria-label="拼写检查语言"></select>'+
    '<span id="spell-note">仅正文。语言、词典、建议和联网选项由系统或浏览器管理。</span>';
  const toggle=group.querySelector('button'),choice=group.querySelector('select');
  for (const [id,label] of languages) choice.add(new Option(label,id));
  function apply(field) {
    if (field?.tagName!=='TEXTAREA'||field!==active?.field||composing) return;
    const prose=enabled&&!state.raw&&!state.readOnly&&
      ['paragraph','heading','list','quote','footnote'].includes(active.block?.kind)&&
      !/^(?: {0,3}(?:\x60{3,}|~{3,}|\$\$|\\\[|---(?:\s|$)|<)| {4}|\t)/.test(field.value.slice(0,40));
    const lang=prose?(language==='auto'?navigator.language:language):null;
    if (field.getAttribute('lang')!==lang) {
      if (lang) field.setAttribute('lang',lang);
      else field.removeAttribute('lang');
    }
    if (field.spellcheck!==prose) field.spellcheck=prose;
    // Offering a suggestion must not modify the source, code or formulas.
    if (field.getAttribute('autocorrect')!=='off') field.setAttribute('autocorrect','off');
  }
  function refresh(save=false) {
    toggle.setAttribute('aria-pressed',String(enabled));
    choice.value=language;
    choice.disabled=!enabled;
    apply(active?.field);
    if (!save) return;
    try {localStorage.setItem(key,JSON.stringify({enabled,language}));}
    catch {notify('无法保存拼写偏好，本次使用期间有效');}
  }
  toggle.onclick=()=>{enabled=!enabled;refresh(true);};
  choice.onchange=()=>{
    if (!allowed(choice.value)) return;
    language=choice.value;refresh(true);
  };
  paper.addEventListener('focusin',event=>apply(event.target));
  hooks.update.push(apply);
  window.addEventListener('languagechange',()=>apply(active?.field));
  const proof=document.createElement('button');
  proof.type='button';proof.id='proof-open';proof.textContent='离线校对与词典…';
  proof.onclick=offlineProof.open;
  group.append(proof);
  macSpelling.install(group,languages,()=>language);
  localPhrases.install(group);
  macPhrase.install(group);
  macGrammar.install(group,languages,()=>language);
  panel.append(group);
  refresh();
}
