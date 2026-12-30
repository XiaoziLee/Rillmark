"""macOS only. Exercise two hidden Tao/Wry editors using scratch files.

Run python3 tests/native-windows.py target/preview/index.html after a preview
build. The isolated binary excludes history, startup recovery, child processes
and persistent browser storage. No test protocol is linked into the app.
Pass --batch alone to open two documents from one argument list and
confirm both private recovery drafts before saving the originals.
Pass --finder alone to read an isolated two-file AppKit pasteboard.
Pass --untitled alone to confirm the first unsaved draft before any file opens.
Pass --continuous [4|100|1024] to check offscreen editing in a visible window.
Pass --continuous-line [4|100|1024] for the same test with zero line breaks.
Pass --rendered [4|100|1024] to edit visible rich paragraphs across windows.
Pass --controlled-rendered for equivalent hidden-host scroll updates only.
Pass --controlled or --controlled-line to drive the queued viewport update
directly in a hidden test host. These runs do not verify frame delivery.
Pass --first-input for a synthetic edit in each disposable document.
Add --extended to include empty, 100 MiB paragraph and single-line documents.
Use --first-input --rich for eight synthetic edits in 100 MiB notes with prose, emoji and typeset equations.
Use --first-input --pictures to check local image decoding and fraction reuse throughout those edits.
Pass --slow-start alone to delay editor readiness past the former hidden deadline.
Pass --pin alone to exercise independent AppKit levels.
Pass --tabs after the preview path to require real NSWindowTabGroup membership.
Pass --plus to exercise the native tab strip action through the responder chain.
Pass --spell to check the fixed word 'speling' with the installed English
dictionary. This opt-in test expects a 'spelling' suggestion.
"""
from pathlib import Path
import base64
import json
import os
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
if sys.platform != 'darwin':
    raise SystemExit('requires macOS AppKit')
html = (ROOT / (sys.argv[1] if len(sys.argv) > 1 else 'target/preview/index.html')).resolve()
rendered = sys.argv[2:3] in (['--rendered'], ['--controlled-rendered'])
controlled = sys.argv[2:3] in (['--controlled'], ['--controlled-line'], ['--controlled-rendered'])
single_line = sys.argv[2:3] in (['--continuous-line'], ['--controlled-line'])
continuous = rendered or controlled or single_line or sys.argv[2:3] == ['--continuous']
finder = '--finder' in sys.argv[2:]
untitled = '--untitled' in sys.argv[2:]
first_input = '--first-input' in sys.argv[2:]
batch = '--batch' in sys.argv[2:]
slow = '--slow-start' in sys.argv[2:]
pin = '--pin' in sys.argv[2:]
plus = '--plus' in sys.argv[2:]
spell = '--spell' in sys.argv[2:]
tabs = plus or '--tabs' in sys.argv[2:]
if not html.is_relative_to((ROOT / 'target').resolve()) or html.name != 'index.html':
    raise SystemExit('expected a local preview in target/')


def replace(file, before, after):
    text = file.read_text()
    if text.count(before) != 1:
        raise RuntimeError(f'probe no longer matches {file.name}: {before}')
    file.write_text(text.replace(before, after))


driver = r"""
const actual=window.rillNative;
window.rillNative=m=>{
  if(m.type==='opened'&&m.writeTickets!==true)throw Error('missing save reply support');
  if(m.type==='saved'){
    if(!Number.isSafeInteger(m.writeTicket)||m.writeTicket!==pendingSave?.ticket)throw Error('wrong save reply');
    actual({type:'cancelled'});
    if(!pendingSave||!dirty)throw Error('unrelated dialog resolved the pending save');
  }
  actual(m);
  if(m.type==='opened'){
    if(documentId!==1||state.text!==state.name)throw Error('unexpected initial document');
    if(state.name==='one.md')independentWindow();
    draw(state.text.length);
    replaceActive(state.name+' 🙂');
    saveFile();
  }
  if(m.type==='saved'&&!dirty&&state.text===state.name+' 🙂'&&m.name===state.name){
    const ready=()=>send('painted',{name:'probe-'+state.name,loaded:true,large:false});
    if(state.name==='one.md')return ready();
    window.rillWindows=info=>{
      if(info.serial!==8||info.rows.length!==2||
        info.rows.find(row=>row.active)?.name!=='two.md'||
        info.rows.find(row=>!row.active)?.name!=='one.md')throw Error('incorrect sibling list');
      ready();
    };
    send('switchWindow',{action:'list',serial:8});
  }
};
"""
check = r"""
if let Request::Painted { ref name,.. } = request
    && let Some(file)=name.strip_prefix("probe-") {
    assert_eq!(if owner==first{"one.md"}else{"two.md"},file);
    let s=&editors.get_mut(owner).unwrap().session;
    assert_eq!(s.document_id(),1);
    assert!(!s.dirty);
    println!("isolated write {file}");
    if owner!=first {
        assert_eq!(editors.active_first().count(),2);
        println!("isolated window list OK");
        assert!(proxy.send_event(Message{owner,request:Request::Close}).is_ok());
    }
    return;
}
"""
closed = r"""
if state!=1{panic!("unexpected editor close status {state}")}
if owner!=first {
    assert_eq!(editors.active_first().count(),1);
    assert_eq!(focus.current(),Some(first));
    assert!(proxy.send_event(Message{owner:first,request:Request::Quit}).is_ok());
} else if focus.current().is_none(){
    println!("isolated close and quit OK");
}
"""
if finder:
    if any((first_input,batch,untitled,tabs,pin,spell,slow)):
        raise SystemExit('Pass --finder alone')
    images = [('图 甲', ROOT/'docs/media/Rillmark.png'), ('100% 蓝', ROOT/'assets/Rillmark-64.png')]
    refs = ['!['+name+'](data:image/png;base64,'+base64.b64encode(path.read_bytes()).decode()+')'
            for name,path in images]
    expected = '\ufeff甲'+'\r\n\r\n'.join(refs)+'乙\r\n'
    driver = r"""
const receive=window.rillNative;
const fired=name=>send('painted',{name,loaded:true,large:false});
let inserted=false;
hooks.status.push(()=>{
  if(!inserted&&dirty&&state.text.includes('100% 蓝')){
    inserted=true;
    queueMicrotask(()=>saveFile());
  }
});
window.rillNative=m=>{
  receive(m);
  if(m.type==='opened'){
    state.raw=true;draw(1);
    fired('finder-menu');
  }else if(m.type==='saved'){
    runMenu('undo');
    fired(serialized()==='\ufeff甲乙\r\n'&&dirty?'finder-ok':'finder-undo-failed');
  }else if(m.type.startsWith('picturePaste')&&m.message)fired('finder-error');
};
"""
    check = r"""
if let Request::Painted { ref name, .. } = request && name.starts_with("finder-") {
    if name=="finder-menu" {
        assert!(proxy.send_event(Message{owner,request:Request::Menu("paste-picture-files".into())}).is_ok());
    }else{
        assert_eq!(name,"finder-ok");
        println!("private paste and undo confirmed");
        *flow=ControlFlow::Exit;
    }
    return;
}
"""
    closed = ''
if untitled:
    if any((first_input,batch,tabs,pin,spell,slow)):
        raise SystemExit('Pass --untitled alone')
    driver = r"""
const receive=window.rillNative;
window.rillNative=m=>{
  receive(m);
  if(m.type==='draftSaved'){
    if(documentId!==0||!dirty||!fileInfo.writeTickets||!Number.isSafeInteger(m.draftTicket))
      throw Error('missing initial receipt');
    send('painted',{name:'untitled-draft',loaded:false,large:false});
  }
};
draw(0);
replaceActive('未命名首稿 👩‍💻');
flushDraft();
"""
    check = r"""
if let Request::Painted { ref name, .. } = request
    && name=="untitled-draft" {
    let session=&editors.get_mut(owner).unwrap().session;
    assert_eq!(session.document_id(),0);
    assert!(session.dirty);
    println!("untitled draft confirmed");
    *flow=ControlFlow::Exit;
    return;
}
"""
    closed = ''
if continuous:
    if len(sys.argv)>4 or (len(sys.argv)==4 and sys.argv[3] not in ('4','100','1024')):
        raise SystemExit('Pass a single scrolling mode and optionally 4, 100 or 1024')
    from controlled_scroll import check_dispatch, instrument
    fragments = Path(__file__).resolve().parent / 'guest'
    stem = 'mac-rendered' if rendered else 'mac-continuous'
    driver = (fragments/f'{stem}.js').read_text()
    check = (fragments/f'{stem}.rs').read_text()
    closed = ''
if first_input:
    pictures = sys.argv[2:] == ['--first-input', '--pictures']
    rich = pictures or sys.argv[2:] == ['--first-input', '--rich']
    if not rich and sys.argv[2:] not in (['--first-input'], ['--first-input', '--extended']):
        raise SystemExit('Pass --first-input [--extended | --rich | --pictures]')
    # The visible state is reported but not required. A forced geometry read
    # confirms layout, not a painted frame or actual IME/keyboard latency.
    driver = r"""
const originalReceive=window.rillNative;
let probing=false;
window.rillNative=message=>{
  const start=performance.now();
  originalReceive(message);
  if(message.type!=='opened'||probing)return;
  probing=true;
  const report=data=>send('painted',{name:'input-'+JSON.stringify(data),loaded:true,large:state.large});
  const attempt=async()=>{
    const blank=message.size===0&&state.text==='';
    const prefix=blank?'':'首段';
    const p=blank?paper.querySelector('textarea'):paper.querySelector('p')||paper.querySelector('.flow-run');
    if(!p||pageBusy||switching||flow.reading){
      if(performance.now()-start<12000)return setTimeout(attempt,10);
      return report({error:'not ready'});
    }
    const bounds=p.getBoundingClientRect();
    if(!bounds.width||!bounds.height||!p.textContent.includes(prefix))return report({error:'no layout'});
    const laidOut=performance.now();
    const preview=inspectPreview();
    if(trackPictures)preview.pictures=paper.querySelectorAll('img[data-path="dawn.png"]').length;
    const begin=performance.now();
    draw(0);
    const field=active?.field;
    if(!field||!field.value.startsWith(prefix)||(blank&&field.value!=='')||field.disabled||field.readOnly)return report({error:'no editor'});
    field.getBoundingClientRect();
    const focused=performance.now();
    const units=field.value.length;
    const tracked=trackPictures?.(preview,field);
    const first=tracked?performance.now():focused;
    field.setRangeText('甲',0,0,'end');
    field.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:'甲'}));
    const rect=active.field.getBoundingClientRect();
    const done=performance.now();
    if(!rect.width||!rect.height||!state.text.startsWith('甲'+prefix)||!dirty||!active.field.value.startsWith('甲'+prefix)||
       (blank&&state.text!=='甲'))
      return report({error:'edit rejected'});
    let following_ms;
    if(preview){
      tracked?.check('甲');
      if(active.field!==field||field.selectionEnd!==1||!pageEdits.get(0)?.text.startsWith('甲'+prefix))
        return report({error:'first edit did not reach page'});
      preview.units=units;
      following_ms=[];
      let typed='甲';
      // Force layout on every edit. Keep validation out of the timed
      // interval and reject a missing glyph or replaced editor immediately.
      for(const glyph of '乙丙丁戊己庚辛'){
        const t=performance.now();
        field.setRangeText(glyph,typed.length,typed.length,'end');
        field.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:glyph}));
        const box=field.getBoundingClientRect();
        following_ms.push(performance.now()-t);
        typed+=glyph;
        tracked?.check(typed);
        if(!box.width||!box.height||field!==active?.field||field.selectionEnd!==typed.length||
           !field.value.startsWith(typed+prefix)||!state.text.startsWith(typed+prefix)||
           !pageEdits.get(0)?.text.startsWith(typed+prefix))
          return report({error:'subsequent edit rejected'});
      }
    }
    if(tracked)await tracked.finish();
    report({preview,following_ms,layout_ms:laidOut-start,activate_ms:focused-begin,input_ms:done-first,
      large:state.large,blank,hidden:document.hidden,patches:pageEdits.size});
  };
  setTimeout(attempt,0);
};
"""
    # The optional DOM inspection is outside the layout and activation intervals.
    driver += """
function inspectPreview(){
  const count=selector=>paper.querySelectorAll(selector).length;
  return {nodes:count('*'),formulas:count('math'),powers:count('msup'),
    fractions:count('mfrac'),bold:count('strong')};
}
""" if rich else "function inspectPreview(){}"
    driver += """
function trackPictures(preview,field){
  const sheet=active.node.querySelector('.inline-sheet');
  const images=Array.from(sheet?.querySelectorAll('img')??[]);
  const fractions=Array.from(sheet?.querySelectorAll('mfrac')??[]);
  const nodes=[...images,...fractions],source=field.value;
  preview.activePictures=images.length;
  preview.activeFractions=fractions.length;
  preview.retained=images.length===source.split('dawn.png').length-1&&
    fractions.length===source.split('frac{1}{2}').length-1&&
    images.every(img=>img.dataset.path==='dawn.png'&&img.alt==='日出'&&
      img.getAttribute('width')===(source.includes('<img ')?'24':null));
  return {
    check(typed){
      preview.retained&&=field.value===typed+source&&nodes.every(el=>el.isConnected&&active.node.contains(el));
    },
    async finish(){
      // Decoding can finish after the synchronous burst. Keep the wait
      // out of the input times and verify the original elements again.
      const deadline=performance.now()+10000;
      while(images.some(img=>!img.complete||!img.naturalWidth)&&performance.now()<deadline)
        await new Promise(r=>setTimeout(r,20));
      preview.decoded=images.length>0&&images.every(img=>img.complete&&img.naturalWidth>0&&img.naturalHeight>0);
      preview.retained&&=nodes.every(el=>el.isConnected&&active?.node.contains(el));
    }
  };
}
""" if pictures else "const trackPictures=null;"
    check = r"""
if let Request::Painted { ref name, .. } = request
    && let Some(data) = name.strip_prefix("input-") {
    let mut result:serde_json::Value=serde_json::from_str(data).unwrap();
    result["host_ms"]=json!(started.elapsed().as_secs_f64()*1000.0);
    println!("input-probe {result}");
    *flow=ControlFlow::Exit;
    return;
}
"""
    closed = ''
if batch:
    if any((tabs,pin,spell,slow)):
        raise SystemExit('Pass --batch alone to exercise the native argument list')
    driver = driver.replace("    if(state.name==='one.md')independentWindow();", "")
    driver = driver.replace("    saveFile();", """    if(!m.draftTickets)throw Error('missing draft support');
    flushDraft();
  }
  if(m.type==='draftSaved'){
    if(!dirty||!Number.isSafeInteger(m.draftTicket)||pendingSave)throw Error('bad draft state');
    saveFile();""")
    # Wait until both asynchronous saves have replied. Either WebView may
    # finish first when startup is driven by command-line arguments.
    check = check.replace('    if owner!=first {', '''    {
        use std::sync::atomic::{AtomicU8,Ordering};
        static SAVED:AtomicU8=AtomicU8::new(0);
        let bit=if owner==first {1}else{2};
        if SAVED.fetch_or(bit,Ordering::SeqCst)|bit!=3{return}
        let owner=editors.active_first().find(|(id,_)|*id!=first).unwrap().0;
        println!("command line batch OK");''')
if tabs:
    driver = driver.replace('independentWindow();', "runMenu('new-tab');")
    if plus:
        driver = driver.replace("runMenu('new-tab');", "send('painted',{name:'press-plus',loaded:true,large:false});")
        check = r"""
        if matches!(&request,Request::Painted{name,..} if name=="press-plus"){
            use tao::platform::macos::WindowExtMacOS;
            let e=editors.get_mut(owner).unwrap();
            let w=unsafe{&*e.window.ns_window().cast::<objc2_app_kit::NSWindow>()};
            assert!(unsafe{w.tryToPerform_with(objc2::sel!(newWindowForTab:),None)});
            println!("AppKit plus action OK");
            return;
        }
        """ + check
    driver = driver.replace('      ready();', r"""
      draw(state.text.length);
      const field=active.field;
      field.value=state.name+' 独立草稿';
      replaceActive(field.value);
      field.setSelectionRange(1,4,'backward');
      window.finishScratch=()=>{
        if(!dirty||active.field!==field||field.value!==state.name+' 独立草稿'||
          field.selectionStart!==1||field.selectionEnd!==4||field.selectionDirection!=='backward')throw Error('lost draft');
        runMenu('undo');
        if(dirty||state.text!==state.name+' 🙂')throw Error('lost history');
        ready();
      };
      send('painted',{name:'scratch',loaded:true,large:false});
    """)
    check = r"""
    if matches!(&request,Request::Painted{name,..} if name=="scratch"){
        assert_ne!(owner,first);
        assert!(editors.get_mut(owner).unwrap().session.dirty);
        picker::handle(&mut editors,owner,99,&picker::Action::SplitTab);
        assert_eq!(tabs::order(&editors,owner).len(),2);
        picker::handle(&mut editors,owner,1,&picker::Action::SplitTab);
        assert_eq!(tabs::order(&editors,first),[first]);
        assert_eq!(tabs::order(&editors,owner),[owner]);
        {
            use tao::platform::macos::WindowExtMacOS;
            let target=editors.get_mut(owner).unwrap().window.tabbing_identifier();
            assert_ne!(target,editors.get_mut(first).unwrap().window.tabbing_identifier());
        }
        assert!(tabs::split(&editors,owner).is_err());
        picker::handle(&mut editors,owner,99,&picker::Action::MergeTabs);
        assert_eq!(tabs::order(&editors,owner),[owner]);
        picker::handle(&mut editors,owner,1,&picker::Action::MergeTabs);
        assert_eq!(tabs::order(&editors,owner),[owner,first]);
        assert!(tabs::merge(&editors,owner).is_err());
        let e=editors.get_mut(owner).unwrap();
        assert!(e.session.dirty);
        e.view.evaluate_script("window.finishScratch()").unwrap();
        println!("split and merge with dirty document OK");
        return;
    }
    """ + check
    check = check.replace('println!("isolated window list OK");', r"""
        use tao::platform::macos::WindowExtMacOS;
        use objc2_app_kit::NSWindow;
        let native = |id| editors.active_first().find(|(i,_)| *i==id).unwrap().1.window.ns_window().cast::<NSWindow>();
        let a=unsafe{&*native(first)};
        let b=unsafe{&*native(owner)};
        let group=a.tabGroup().expect("first tab group");
        assert_eq!(group.windows().len(),2);
        assert_eq!(b.tabGroup().unwrap().windows().len(),2);
        assert!(group.isTabBarVisible());
        assert!(std::ptr::eq(&*group.selectedWindow().unwrap(),b));
        picker::handle(&mut editors,owner,99,&picker::Action::Tab {backward:false});
        assert!(std::ptr::eq(&*group.selectedWindow().unwrap(),b));
        picker::handle(&mut editors,owner,1,&picker::Action::Tab {backward:true});
        assert_eq!(focus.current(),Some(first));
        assert!(std::ptr::eq(&*group.selectedWindow().unwrap(),a));
        picker::handle(&mut editors,first,1,&picker::Action::Tab {backward:false});
        assert_eq!(focus.current(),Some(owner));
        assert!(std::ptr::eq(&*group.selectedWindow().unwrap(),b));
        picker::handle(&mut editors,owner,1,&picker::Action::Focus {key:first.key()});
        assert!(std::ptr::eq(&*group.selectedWindow().unwrap(),a));
        picker::handle(&mut editors,first,1,&picker::Action::Cycle {backward:true});
        assert!(std::ptr::eq(&*group.selectedWindow().unwrap(),b));
        println!("scoped tab switching OK");
        println!("two sibling tabs OK");
        println!("isolated window list OK");
    """)
else:
    check = check.replace('println!("isolated window list OK");', r"""
        use tao::platform::macos::WindowExtMacOS;
        for (_,e) in editors.active_first() {
            let window=unsafe{&*e.window.ns_window().cast::<objc2_app_kit::NSWindow>()};
            assert!(window.tabGroup().is_none_or(|group|group.windows().len()==1));
        }
        println!("isolated window list OK");
    """)
if spell:
    # Let the production bridge and NSSpellChecker handle the one explicit
    # query. Verify correction and both undo steps before opening window two.
    driver = driver.replace("    if(state.name==='one.md')", r"""
    if(state.name==='one.md'){
      draw(state.text.length);
      const value='🦀 **speling**';
      active.field.value=value;
      replaceActive(value);
      active.field.setSelectionRange(5,12,'backward');
      const resume=window.rillNative;
      window.rillNative=reply=>{
        resume(reply);
        if(reply.type!=='spellWord')return;
        window.rillNative=resume;
        const fix=[...document.querySelectorAll('#mac-spelling section button')]
          .find(b=>b.textContent==='spelling');
        if(!fix)throw Error('requires an installed English dictionary suggesting spelling');
        fix.click();document.querySelector('#mac-apply').click();
        if(state.text!=='🦀 **spelling**')throw Error('bad correction');
        runMenu('undo');
        if(state.text!==value||active.field.selectionStart!==5||active.field.selectionEnd!==12||
           active.field.selectionDirection!=='backward')throw Error('lost pre-correction selection');
        runMenu('undo');
        if(dirty||state.text!==state.name)throw Error('lost scratch document');
        send('painted',{name:'spelling-ok',loaded:true,large:false});
        proceed();
      };
      runMenu('spell-word');
      document.querySelector('#mac-spelling select').value='en-US';
      document.querySelector('#mac-check').click();
      return;
    }
    proceed();
    function proceed(){
    if(state.name==='one.md')""",1).replace('    saveFile();', '    saveFile();\n    }')
    check = r"""
    if matches!(&request,Request::Painted{name,..} if name=="spelling-ok"){
        assert_eq!(owner, first);
        assert!(!editors.get_mut(owner).unwrap().session.dirty);
        println!("AppKit spelling correction and undo OK");
        return;
    }
    """ + check

if pin:
    if tabs:
        raise SystemExit('--pin requires separate windows')
    driver = driver.replace("      ready();", """      window.pinComplete=ready;
      runMenu('window-pin');""", 1).replace("  actual(m);", """  actual(m);
  if(m.type==='windowPin'){
    if(m.active)send('painted',{name:'check-pin',loaded:true,large:false});
    else window.pinComplete();
  }""", 1)
    check = """
    if let Request::Painted { ref name,.. } = request && name=="check-pin" {
        assert!(owner!=first);
        assert!(!editors.get_mut(first).unwrap().window.is_always_on_top());
        assert!(editors.get_mut(owner).unwrap().window.is_always_on_top());
        println!("isolated AppKit pin OK");
        editors.get_mut(owner).unwrap().view.evaluate_script("runMenu('window-pin')").unwrap();
        return;
    }
    """ + check.replace('    if owner!=first {', '''    if owner!=first {
        assert!(!editors.get_mut(owner).unwrap().window.is_always_on_top());
        println!("AppKit unpin OK");''', 1)

if slow:
    # An occluded WKWebView can suspend JS timers before ready. Delay
    # the bootstrap from the native probe, then resume the original page.
    check = r"""
if let Request::Painted { ref name, .. } = request
    && name=="hold-start" {
    let clock=proxy.clone();
    eprintln!("probe holding bootstrap");
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(2300));
        let _=clock.send_event(Message{owner,request:Request::Menu("resume-probe".into())});
    });
    return;
}
if let Request::Menu(ref name)=request && name=="resume-probe" {
    editors.get_mut(owner).unwrap().view.evaluate_script_with_callback(
        "window.resumeProbe();document.hidden",
        |hidden|eprintln!("probe resumed hidden={hidden}")).unwrap();
    return;
}
"""
    closed = ''

with tempfile.TemporaryDirectory(prefix='windows-', dir=ROOT / 'target') as folder:
    work = Path(folder)
    host = work / 'native'
    src = host / 'src'
    shutil.copytree(ROOT / 'native/src', src)
    shutil.copytree(ROOT / 'src', work / 'src')
    for name in ('Cargo.toml', 'Cargo.lock'):
        shutil.copyfile(ROOT / 'native' / name, host / name)
    # A separate binary target reuses the dependency cache while never
    # replacing the development or release executable.
    binary = 'rendered-window-probe' if rendered else 'window-probe'
    with (host / 'Cargo.toml').open('a') as manifest:
        manifest.write(f'\n[[bin]]\nname="{binary}"\npath="src/probe.rs"\n')
    shutil.move(src / 'main.rs', src / 'probe.rs')
    (host / 'build.rs').write_text('fn main(){println!("cargo:rustc-check-cfg=cfg(editor_built)");println!("cargo:rustc-cfg=editor_built");}')
    replace(src / 'probe.rs', '../../dist/index.html', '../../editor.html')
    page = work / 'editor.html'
    if controlled:
        page.write_text(instrument(html.read_text()))
    else:
        shutil.copyfile(html, page)
    if slow:
        replace(page, '    start();', """    await new Promise(r=>{
        window.resumeProbe=r;
        send('painted',{name:'hold-start',loaded:false,large:false});
    });
    delete window.resumeProbe;
    start();""")
    else:
        replace(page, "document.body.dataset.ready='true';", "document.body.dataset.ready='true';"+driver)
    for filename in ('one.md', 'two.md'):
        (work / filename).write_text(filename)
    if finder:
        (work/'one.md').write_bytes('\ufeff甲乙\r\n'.encode())
        for name,path in images:
            shutil.copyfile(path,work/(name+'.png'))
        # Change only the origin of the board in our disposable copy. Fail
        # before building if the general clipboard is still referenced here.
        reader=src/'session/finder.rs'
        replace(reader,'NSPasteboard::generalPasteboard()',r"""*{
            use objc2::runtime::ProtocolObject;
            use objc2_app_kit::NSPasteboardWriting;
            use objc2_foundation::{NSArray,NSString,NSURL};
            let board=NSPasteboard::pasteboardWithUniqueName();
            let root=std::env::current_dir().unwrap();
            let url=|name: &str| NSURL::fileURLWithPath(&NSString::from_str(root.join(name).to_str().unwrap()));
            let a=url("图 甲.png");
            let b=url("100% 蓝.png");
            let list: [&ProtocolObject<dyn NSPasteboardWriting>;2]=[
                ProtocolObject::from_ref(&*a),ProtocolObject::from_ref(&*b)
            ];
            assert!(board.writeObjects(&NSArray::from_slice(&list)));
            board
        }""")
        assert 'generalPasteboard' not in reader.read_text()
    session = src / 'session.rs'
    if not any((slow,batch,first_input,untitled,finder,continuous)):
        replace(session, 'initial_entry: entry,', 'initial_entry: entry, incoming: Some("two.md".into()),')
    for factory in ['super::versions::Versions', 'super::recents::Recent', 'Drafts']:
        if (batch or untitled or continuous) and factory == 'Drafts':
            replace(src / 'drafts.rs', '    #[cfg(test)]\n    pub fn at(path:', '    pub fn at(path:')
            replace(session, 'Drafts::local()', 'Drafts::at(&std::env::current_dir().unwrap())')
        else:
            replace(session, f'{factory}::local()', f'{factory}::default()')
    desktop = src / 'desktop.rs'
    # Hidden WebKit can suspend the animation frames that repaint a scrolled viewport.
    if not continuous or controlled:
        replace(desktop, 'WindowBuilder::new()', 'WindowBuilder::new().with_visible(false)')
    replace(desktop, 'editor.window.set_focus();', '')
    replace(desktop, 'let _ = editor.view.focus();', 'let _ = editor;')
    replace(desktop, 'WebViewBuilder::new();', 'WebViewBuilder::new().with_incognito(true);')
    picker = src / 'desktop/picker.rs'
    replace(picker, 'next.window.set_focus();', '')
    replace(picker, 'let _ = next.view.focus();', '')
    replace(desktop, 'match request {\n            Request::Close | Request::Quit', check+'\nmatch request {\n            Request::Close | Request::Quit')
    line = 'closing.answer(&mut editors, owner, serial, state);'
    replace(desktop, line, line+closed)
    replace(src / 'new_window.rs', 'std::env::current_exe()', 'Err::<std::path::PathBuf,_>(io::Error::other("process fallback disabled"))')
    target = ROOT / 'native/target'
    env = {**os.environ, 'CARGO_BUILD_JOBS': '2', 'RILLMARK_SEPARATE_WINDOWS': '0'}
    subprocess.run(['cargo', '+1.99.1', 'build', '--locked', '--offline', '--manifest-path',
                    host / 'Cargo.toml', '--target-dir', target, '--bin', binary],
                   cwd=work, env=env, check=True)
    if continuous:
        import hashlib
        from scroll_fixture import write_sample, TOKEN as token, EXTRA as extra
        sizes = [int(sys.argv[3])] if len(sys.argv)>3 else [4, 100, 1024]
        for mib in sizes:
            assert mib in (4,100,1024)
            if rendered:
                from rendered_scroll import run_rendered
                run_rendered(target / 'debug' / binary, work, env, mib, controlled)
                continue
            size = mib*1048576
            path = work/'one.md'
            expected = write_sample(path, work/'tail.bin', mib, single_line)
            print('fixture', 'single-line' if single_line else 'mixed-EOL', mib, flush=True)
            run = subprocess.run([target/'debug/window-probe','--new-window','one.md'],
                cwd=work,env=env,timeout=150,text=True,stdout=subprocess.PIPE)
            print(run.stdout,flush=True)
            run.check_returncode()
            observed = [line.split()[2:] for line in run.stdout.splitlines() if line.startswith('continuous bytes ')]
            records = [('original',size),('removed',size-len(token)),('edited',size-len(token)+len(extra))]
            check_dispatch(run.stdout, controlled)
            assert observed == [[kind,str(n)] for kind,n in records+[records[0],records[2]]]
            assert 'continuous complete' in run.stdout and 'continuous scrolled' in run.stdout
            with path.open('rb') as saved:
                assert hashlib.file_digest(saved,'sha256').digest()==expected
            print('verified',mib,'MiB',expected.hex(),flush=True)
        sys.exit(0)
    if finder:
        run = subprocess.run([target/'debug/window-probe','--new-window','one.md'],
            cwd=work,env=env,check=True,timeout=35,text=True,stdout=subprocess.PIPE)
        assert 'private paste and undo confirmed' in run.stdout
        assert (work/'one.md').read_bytes()==expected.encode()
        print('private AppKit file URLs, real Rust worker + WKWebView insertion, save and undo OK')
        sys.exit(0)
    if untitled:
        run = subprocess.run([target/'debug/window-probe','--new-window'],
            cwd=work,env=env,check=True,timeout=35,text=True,stdout=subprocess.PIPE)
        assert 'untitled draft confirmed' in run.stdout
        assert [path.read_bytes() for path in (work/'Drafts').glob('*.draft')]==['未命名首稿 👩‍💻'.encode()]
        print('untitled draft receipt and exact recovered bytes OK')
        sys.exit(0)
    if slow:
        for args in ([], ['one.md']):
            run = subprocess.run([target/'debug/window-probe', '--measure-startup', *args],
                                 cwd=work, env=env, check=True, timeout=20, text=True, capture_output=True)
            result=json.loads(run.stdout)
            times={name:float(ms) for kind,name,ms in (line.split() for line in run.stderr.splitlines()
                   if line.startswith('rillmark '))}
            assert 'probe holding bootstrap' in run.stderr and 'probe resumed hidden=true' in run.stderr,run.stderr
            assert times['ready']>2200
            assert times['occluded']>=times['ready']+490
            assert result['loaded']==bool(args) and result.get('skipped')=='hidden'
            assert 'elapsed_ms' not in result
            print('delayed hidden launch', args, times)
        sys.exit(0)
    if first_input:
        import hashlib
        def digest(path):
            with path.open('rb') as stream:
                return hashlib.file_digest(stream, 'sha256').hexdigest()
        from input_cases import fixture, reading, samples
        if pictures:
            shutil.copyfile(ROOT / 'docs/mac-0.33.18/dawn.png', work / 'dawn.png')
        for shape, mib in samples('--extended' in sys.argv[2:], rich, pictures):
            path = work / f'首段-{shape}-{mib}.md'
            size = fixture(path, shape, mib)
            before = digest(path)
            for trial in range(1, 4):
                run = subprocess.run([target/'debug/window-probe','--new-window',path.name],
                    cwd=work,env=env,check=True,timeout=35,text=True,stdout=subprocess.PIPE)
                records = [json.loads(s.removeprefix('input-probe ')) for s in run.stdout.splitlines()
                           if s.startswith('input-probe ')]
                print(json.dumps(reading(records, shape, size, trial)), flush=True)
            assert before==digest(path)
        sys.exit(0)
    arguments = ['one.md', 'one.md', 'two.md'] if batch else ['one.md']
    run = subprocess.run([target / 'debug/window-probe', '--new-window', *arguments],
                         cwd=work, env=env, check=True, timeout=35, text=True, stdout=subprocess.PIPE)
    for filename in ('one.md', 'two.md'):
        assert (work / filename).read_text() == filename+' 🙂'
        assert f'isolated write {filename}' in run.stdout
    assert 'isolated window list OK' in run.stdout and 'isolated close and quit OK' in run.stdout
    if batch:
        assert 'command line batch OK' in run.stdout
        assert (work / 'Drafts').is_dir() and not any((work / 'Drafts').iterdir())
        print('isolated two-window draft acknowledgements and clean retirement OK')
    if tabs:
        assert 'two sibling tabs OK' in run.stdout
        assert 'scoped tab switching OK' in run.stdout
        assert 'split and merge with dirty document OK' in run.stdout
    if plus:
        assert 'AppKit plus action OK' in run.stdout
    if spell:
        assert 'AppKit spelling correction and undo OK' in run.stdout
    if pin:
        assert 'isolated AppKit pin OK' in run.stdout and 'AppKit unpin OK' in run.stdout
    print(run.stdout.strip())
