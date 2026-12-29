#!/bin/sh
# Run ONLY in a disposable Ubuntu Base guest with the installed Rillmark DEB.
set -eu
test "$(id -u)" = 1000
test "$HOME" = /home/probe
test -f /rillmark-edit-guest
test -s /inputs/release.deb
test "$XDG_RUNTIME_DIR" = /run/user/1000
test -n "$DBUS_SESSION_BUS_ADDRESS"
export LC_ALL=C.UTF-8
cd "$HOME"
unset DISPLAY
Xvfb :98 -nolisten tcp -screen 0 2560x1800x24 -noreset &
xserver=$!
weston_pid=
cleanup() {
    code=$?
    if [ "$code" -ne 0 ]; then
        echo "Wayland test failed ($code) at ${stage:-startup}, diagnostic tail"
        for file in weston.log client.log output.log copy.log ibus.log source.log; do
            if { [ "$file" = client.log ] || [ "$file" = ibus.log ]; } &&
                [ -s "$file" ] && [ -f /inputs/ibus-test ]; then
                grep -aE 'member ->|Error:|WARNING|set_title' "$file" | tail -n 20
                grep -aEo 'wl_(pointer|keyboard)[@#][0-9]+\.(axis|key)\([0-9., -]+\)' "$file" | tail -5
                continue
            fi
            if [ -e "$file" ]; then tail -n 14 "$file"; fi
        done
    fi
    if [ -n "$weston_pid" ]; then kill "$weston_pid" || true; fi
    kill "$xserver" || true
}
trap cleanup EXIT
until_ready() {
    tries=0
    until "$@"; do
        tries=$((tries+1))
        if [ "$tries" -ge 120 ]; then echo "Timeout: $*"; return 1; fi
        sleep 0.25
    done
}
outer() { DISPLAY=:98 timeout 12 xdotool "$@"; }
key_delay=0.6
if [ "$(cat /inputs/arch)" = amd64 ]; then key_delay=1.5; fi
key() { outer key --clearmodifiers --delay 75 "$1"; sleep "$key_delay"; }
matches() { test -s "$1" && test -s "$2" && [ "$(sha256sum <"$1")" = "$(sha256sum <"$2")" ]; }
clipboard_matches() {
    timeout 12 wl-paste --no-newline >"$1" 2>>copy.log && matches "$1" "$2"
}
ready_document() {
    # A title can appear before WebKit has made the source interactive.
    # Only a full, byte-identical copy from this window proves readiness.
    key ctrl+a
    key ctrl+c
    until_ready clipboard_matches ready-copy seed
    # Change ownership again before the post-wheel copy. A stale read
    # from the readiness check must never count as that second copy.
    printf 'clipboard reset %s' "$scale" >marker
    timeout 12 wl-copy -t 'text/plain;charset=utf-8' <marker 2>>copy.log
    until_ready clipboard_matches current marker
    echo "Weston ready $scale $(sha256sum ready-copy | cut -d' ' -f1)"
}
until_ready test -S /tmp/.X11-unix/X98

for scale in 1 2; do
    stage="compositor $scale"
    # XTest addresses the outer Weston window only. The application and
    # clipboard clients have no DISPLAY and no XWayland server is started.
    export HOME="/home/probe/browser-$scale" WAYLAND_DISPLAY="wayland-$scale"
    mkdir -m 700 "$HOME"
    cd "$HOME"
    shell=kiosk-shell.so
    # The kiosk shell hides the editor as soon as the drag source maps.
    if [ -s /inputs/drag-test ]; then shell=desktop-shell.so; fi
    DISPLAY=:98 weston --backend=x11 --renderer=pixman --shell="$shell" \
        --no-config --idle-time=0 --socket="$WAYLAND_DISPLAY" \
        --width=1152 --height=768 --scale="$scale" >weston.log 2>&1 &
    weston_pid=$!
    until_ready test -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY"
    wayland-info >output.log
    grep -q 'xdg_wm_base' output.log
    grep -Eq "scale: *$scale([^0-9]|$)" output.log
    # Weston 13 prints the exact outer XID. Its window may have no searchable
    # WM_NAME until a window manager is attached to this bare X server.
    stage="outer focus $scale"
    output=$(sed -n 's/^.* x11 output [0-9]*x[0-9]*, window id \([0-9][0-9]*\)$/\1/p' weston.log)
    test -n "$output"
    outer getwindowgeometry "$output"
    outer windowfocus --sync "$output"
    document="笔记 $scale.md"
    cp "/inputs/wayland-$scale.md" seed
    cp seed "$document"
    printf ' / 剪贴板 %s' "$scale" >suffix
    cat seed suffix >expected
    if [ -s /inputs/ibus-test ]; then
        . /inputs/ibus-test
        start_ibus
    fi
    # Let the installed desktop registration open a real local file.
    stage="xdg-open $scale"
    GDK_BACKEND=wayland XDG_CURRENT_DESKTOP=GNOME XDG_SESSION_TYPE=wayland \
        WAYLAND_DEBUG=client xdg-open "$HOME/$document" >client.log 2>&1
    title="xdg_toplevel[@#][0-9]+\.set_title\(\"笔记 $scale\.md — Rillmark\"\)"
    until_ready grep -aEq "$title" client.log
    echo RILLMARK_WAYLAND_XDG "$scale"
    stage="client scale $scale"
    grep -aEo "$title" client.log | tail -1
    until_ready grep -Eq "wl_output.*\.scale\($scale\)" client.log
    grep -E "wl_output.*\.scale\($scale\)" client.log | tail -1
    if [ "$scale" = 2 ]; then
        until_ready grep -Eq 'wl_surface.*\.set_buffer_scale\(2\)' client.log
        grep -E 'wl_surface.*\.set_buffer_scale\(2\)' client.log | tail -1
    fi
    echo RILLMARK_WAYLAND_SCALE "$scale"
    stage="source ready $scale"
    # Match the X11 driver's allowance for the emulated x86 guest.
    if [ "$(cat /inputs/arch)" = amd64 ]; then sleep 9; else sleep 2; fi
    key ctrl+slash
    ready_document
    stage="wheel $scale"
    key ctrl+Home
    if [ "$(cat /inputs/arch)" = amd64 ]; then sleep 4; fi
    DISPLAY=:98 /inputs/editor-test --weston-scroll "$scale" "$output"
    # Preserve one vertical wheel event and one key-down from the editor
    # itself. Keep the rest of the GTK and IBus protocol streams private.
    for event in 'wl_pointer[@#][0-9]+\.axis\([0-9]+, 0, -?[0-9]+(\.[0-9]+)?\)' \
                 'wl_keyboard[@#][0-9]+\.key\([0-9]+, [0-9]+, [0-9]+, 1\)'; do
        until_ready grep -aEq "$event" client.log
        grep -aEo "$event" client.log | tail -1
    done
    stage="copy $scale"
    key ctrl+a
    key ctrl+c
    until_ready clipboard_matches copied seed
    echo RILLMARK_WAYLAND_COPY "$scale" "$(sha256sum copied | cut -d' ' -f1)"
    stage="paste $scale"
    timeout 12 wl-copy -t 'text/plain;charset=utf-8' <suffix 2>>copy.log
    sleep 1
    key ctrl+End
    key ctrl+v
    key ctrl+s
    until_ready matches "$document" expected
    sha256sum "$document" expected
    echo RILLMARK_WAYLAND_PASTE "$scale" "$(sha256sum "$document" | cut -d' ' -f1)"
    if [ -s /inputs/ibus-test ]; then test_ibus; fi
    if [ -s /inputs/drag-test ]; then
        . /inputs/drag-test
        test_drop
    fi
    # End the disposable compositor only after the saved bytes are checked.
    kill "$weston_pid"
    wait "$weston_pid" || true
    weston_pid=
done
