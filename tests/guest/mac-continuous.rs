// Source fragment for the hidden AppKit test host only.
if let Request::Painted { ref name, .. } = request
    && let Some(stage) = name.strip_prefix("continuous-")
{
    use std::io::Read;
    if stage == "done" {
        println!("continuous complete");
        *flow = ControlFlow::Exit;
        return;
    }
    if let Some(error) = stage.strip_prefix("error:") {
        eprintln!("continuous error: {error}");
        *flow = ControlFlow::Exit;
        return;
    }
    if stage == "wait" {
        // Hidden WebKit timers can be suspended. Use a native delay to give
        // the renderer time to settle, without hiding a suspended condition.
        let clock = proxy.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(24));
            let _ = clock.send_event(Message { owner, request: Request::Menu("continuous-ack".into()) });
        });
        return;
    }
    if stage.starts_with("diag:") {
        eprintln!("{stage}");
    } else if let Some(at) = stage.strip_prefix("scroll:") {
        assert!(at.parse::<f64>().unwrap() > 8000.0);
        println!("continuous scrolled {at}");
    } else if let Some(steps) = stage.strip_prefix("steps:") {
        assert_eq!(steps, "15");
        println!("controlled scroll steps {steps}");
    } else if let Some(frames) = stage.strip_prefix("frames:") {
        assert!(frames.parse::<u32>().unwrap() > 0);
        println!("continuous frame callbacks {frames}");
    } else {
        let extra = match stage {
            "original" => "👩🏽‍💻",
            "removed" => "",
            "edited" => "紧接着输入🌿",
            _ => panic!("unknown state {stage}"),
        };
        let prefix = format!("\u{feff}{}{extra}", "x".repeat(4096));
        let mut file = std::fs::File::open("one.md").unwrap();
        let mut tail = std::fs::File::open("tail.bin").unwrap();
        let mut first = vec![0; prefix.len()];
        file.read_exact(&mut first).unwrap();
        eprintln!("checking {stage} size={}",file.metadata().unwrap().len());
        if let Some(pos)=first.iter().zip(prefix.as_bytes()).position(|(a,b)|a!=b) {
            let stop=(pos+32).min(first.len());
            panic!("{stage} differs at {pos} actual={:?} expected={:?}",&first[pos..stop],&prefix.as_bytes()[pos..stop]);
        }
        let bytes = tail.metadata().unwrap().len() + prefix.len() as u64;
        assert_eq!(file.metadata().unwrap().len(), bytes);
        let mut a = vec![0; 262144];
        let mut b = vec![0; a.len()];
        loop {
            let n = tail.read(&mut a).unwrap();
            if n == 0 { break; }
            file.read_exact(&mut b[..n]).unwrap();
            assert!(a[..n] == b[..n], "untouched span changed in {stage}");
        }
        assert_eq!(file.read(&mut b[..1]).unwrap(), 0);
        println!("continuous bytes {stage} {bytes}");
    }
    editors.get_mut(owner).unwrap().view.evaluate_script("window.flowAck()").unwrap();
    return;
}
if let Request::Menu(ref name) = request && name == "continuous-ack" {
    editors.get_mut(owner).unwrap().view.evaluate_script("window.flowAck()").unwrap();
    return;
}
