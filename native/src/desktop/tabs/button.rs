//! AppKit locates newWindowForTab: on the NSWindow responder chain. Keep
//! Tao's NSWindowDelegate untouched, including its close confirmation hook.
use super::super::{Id, Message, Request};
use objc2::{
    DefinedClass, MainThreadMarker, MainThreadOnly, Message as _, define_class, msg_send,
    rc::Retained, runtime::AnyObject,
};
use objc2_app_kit::{NSResponder, NSWindow};
use tao::{event_loop::EventLoopProxy, platform::macos::WindowExtMacOS, window::Window};

struct Target {
    owner: Id,
    proxy: EventLoopProxy<Message>,
}

define_class!(
    #[unsafe(super(NSResponder))]
    #[thread_kind = MainThreadOnly]
    #[name = "RillmarkNewTabResponder"]
    #[ivars = Target]
    struct Responder;

    impl Responder {
        #[unsafe(method(newWindowForTab:))]
        fn new_tab(&self, _: Option<&AnyObject>) {
            let target = self.ivars();
            let _ = target.proxy.send_event(Message {
                owner: target.owner,
                request: Request::Menu("new-tab".into()),
            });
        }
    }
);

pub(in crate::desktop) struct Button {
    window: Retained<NSWindow>,
    action: Retained<Responder>,
    previous: Option<Retained<NSResponder>>,
}

impl Button {
    pub(in crate::desktop) fn install(
        window: &Window,
        proxy: EventLoopProxy<Message>,
        owner: Id,
    ) -> Self {
        let mtm = MainThreadMarker::new().expect("AppKit main thread");
        let responder = Responder::alloc(mtm).set_ivars(Target { owner, proxy });
        // SAFETY: this is a fresh NSResponder subclass with initialized
        // Rust ivars. Tao still owns the live NSWindow on the main thread.
        let action: Retained<Responder> = unsafe { msg_send![super(responder), init] };
        let window = unsafe { &*window.ns_window().cast::<NSWindow>() }.retain();
        // AppKit's links are unretained. Keep every endpoint alive in Button
        // and restore the original responder before the editor is destroyed.
        let previous = unsafe {
            let previous = window.nextResponder();
            action.setNextResponder(previous.as_deref());
            window.setNextResponder(Some(&action));
            previous
        };
        Self {
            window,
            action,
            previous,
        }
    }
}

impl Drop for Button {
    fn drop(&mut self) {
        // SAFETY: editor fields and AppKit responders are destroyed on the
        // main thread. Do not replace a different responder installed later.
        unsafe {
            if self
                .window
                .nextResponder()
                .is_some_and(|r| std::ptr::eq::<NSResponder>(&*r, &**self.action))
            {
                self.window.setNextResponder(self.previous.as_deref());
            }
            self.action.setNextResponder(None);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use objc2::{ClassType, sel};

    #[test]
    fn tab_responder_exposes_the_appkit_action_without_claiming_window_close() {
        let class = Responder::class();
        let method = class.instance_method(sel!(newWindowForTab:)).unwrap();
        // Objective-C actions return void and take self, selector and sender.
        assert_eq!(method.arguments_count(), 3);
        assert_eq!(method.return_type().to_bytes(), b"v");
        assert!(class.instance_method(sel!(windowShouldClose:)).is_none());
    }
}
