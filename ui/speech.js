// Never allow the speech service to select a fallback voice. A voice list
// may arrive late or be replaced between two parts of the same selection.
const localSpeech=(()=>{
  let dismiss;
  const key=v=>JSON.stringify([v.voiceURI,v.name,v.lang]);
  function open(text){
    if(dismiss||composing||switching||pageBusy||document.querySelector('dialog[open]'))return;
    if(!text?.trim())return notify('请先选中需要朗读的文字');
    let parts;
    try{parts=call({op:'speechParts',text}).filter(t=>t.trim())}
    catch(error){return notify(error.message)}
    const dialog=document.createElement('dialog');
    dialog.id='read-aloud';dialog.setAttribute('aria-labelledby','speech-title');
    dialog.innerHTML='<strong id="speech-title">本机朗读</strong><blockquote dir="auto"></blockquote>'+
      '<section><label>声音<select id="speech-voice"></select></label>'+
      '<label>语速<select id="speech-rate"></select></label></section>'+
      '<p role="status"></p><footer><button id="speech-play">开始朗读</button>'+
      '<button id="speech-stop" disabled>停止</button><button id="speech-close">关闭</button></footer>';
    const [voice,speed]=dialog.querySelectorAll('select');
    const [play,stop,close]=dialog.querySelectorAll('button');
    const preview=dialog.querySelector('blockquote'),status=dialog.querySelector('p');
    for(const value of [0.5,0.75,1,1.25,1.5,2])speed.add(new Option(value+' ×',value,false,value===1));
    let engine,utterance,paused=false,waiting=false,index=0;
    try{if(typeof SpeechSynthesisUtterance==='function')engine=window.speechSynthesis}catch{}
    function voices(){
      try{return engine.getVoices().filter(v=>v.localService===true)}catch{return []}
    }
    function refresh(){
      if(utterance)return;
      const options=voices(),choice=voice.value;
      voice.replaceChildren();
      const lang=/[\u3400-\u9fff]/.test(text)?'zh':navigator.language.split('-')[0];
      for(const item of options)voice.add(new Option(item.name+' · '+item.lang,key(item)));
      const preferred=options.find(v=>key(v)===choice)??options.find(v=>v.lang.split(/[-_]/)[0]===lang)
        ??options.find(v=>v.default)??options[0];
      if(preferred)voice.value=key(preferred);
      voice.disabled=speed.disabled=play.disabled=!preferred;
      status.textContent=preferred?'仅使用设备上的声音，共 '+parts.length+' 段。':
        engine?'没有可用的本机声音。请先在系统设置中安装。':'当前环境不支持本机朗读。';
    }
    function reset(message,cancel=false){
      const speaking=utterance;
      utterance=null;
      if(cancel&&speaking){
        try{engine.cancel();if(paused)engine.resume()}catch{}
      }
      paused=waiting=false;index=0;
      play.textContent='开始朗读';stop.disabled=true;
      refresh();
      if(!play.disabled)status.textContent=message;
    }
    function next(){
      if(!dialog.open)return;
      const item=voices().find(v=>key(v)===voice.value);
      if(!item)return reset('原来的声音已不可用，请重新选择。');
      voice.disabled=speed.disabled=true;stop.disabled=false;
      preview.textContent=parts[index];
      preview.scrollTop=0;
      status.textContent='正在朗读第 '+(index+1)+' 段，共 '+parts.length+' 段。';
      play.textContent='暂停';
      try{
        const speech=new SpeechSynthesisUtterance(parts[index]);
        speech.voice=item;speech.lang=item.lang;speech.rate=Number(speed.value);
        utterance=speech;
        speech.onend=()=>{
          if(utterance!==speech)return;
          speech.onend=speech.onerror=null;
          if(++index===parts.length)return reset('已读完。',paused);
          if(paused)waiting=true;else next();
        };
        speech.onerror=()=>{if(utterance===speech)reset('朗读中断，请重试或更换声音。')};
        engine.speak(speech);
      }catch{reset('无法启动朗读，请更换声音。',true)}
    }
    play.onclick=()=>{
      if(!utterance)return next();
      try{
        if(paused){
          paused=false;
          play.textContent='暂停';
          engine.resume();
          if(waiting){waiting=false;next()}
        }else{
          paused=true;
          play.textContent='继续';
          engine.pause();
        }
      }catch{reset('当前环境无法暂停或继续朗读。',true)}
    };
    stop.onclick=()=>reset('已停止。',true);
    function finish(){
      if(dismiss!==finish)return;
      dismiss=null;
      engine?.removeEventListener('voiceschanged',refresh);
      reset('',true);
      dialog.close();dialog.remove();
    }
    dismiss=finish;
    dialog.oncancel=e=>{e.preventDefault();finish()};
    dialog.onclose=close.onclick=finish;
    dialog.onkeydown=e=>e.stopPropagation();
    preview.textContent=parts[0];
    engine?.addEventListener('voiceschanged',refresh);
    refresh();document.body.append(dialog);dialog.showModal();
  }
  hooks.start.push(()=>{
    resetHooks.push(()=>dismiss?.());
    window.addEventListener('pagehide',()=>dismiss?.());
  });
  return {open};
})();
