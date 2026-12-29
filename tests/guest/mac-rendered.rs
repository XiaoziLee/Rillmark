// Installed only in the disposable WKWebView test host. Snapshot the exact
// file at each receipt, before a later undo/redo can replace it again.
if let Request::Painted { ref name, .. } = request
    && let Some(stage) = name.strip_prefix("rendered-")
{
    if stage == "wait" {
        // Timers may be suspended in an occluded WebView. A native wakeup
        // never counts as evidence of a visible animation frame.
        let clock = proxy.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(20));
            let _ = clock.send_event(Message { owner, request: Request::Menu("rendered-ack".into()) });
        });
    } else if matches!(stage, "before" | "edited" | "undo" | "redo") {
        let bytes = std::fs::copy("one.md", format!("{stage}.bin")).unwrap();
        println!("rendered bytes {stage} {bytes}");
        editors.get_mut(owner).unwrap().view.evaluate_script("window.renderedAck()").unwrap();
    } else {
        if let Some(stats) = stage.strip_prefix("complete:") {
            println!("rendered complete {stats}");
        } else {
            eprintln!("rendered failure {stage}");
        }
        *flow = ControlFlow::Exit;
    }
    return;
}
if let Request::Menu(ref name) = request && name == "rendered-ack" {
    editors.get_mut(owner).unwrap().view.evaluate_script("window.renderedAck()").unwrap();
    return;
}
