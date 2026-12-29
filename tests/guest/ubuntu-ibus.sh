# Loaded only by ubuntu-wayland.sh inside the temporary guest.
start_ibus() {
    stage="IBus startup $scale"
    export GTK_IM_MODULE=ibus GDK_BACKEND=wayland GSETTINGS_BACKEND=memory
    dbus-update-activation-environment DISPLAY= HOME WAYLAND_DISPLAY XDG_RUNTIME_DIR \
        GDK_BACKEND GSETTINGS_BACKEND
    test "$(gsettings get com.github.libpinyin.ibus-libpinyin.libpinyin enable-cloud-input)" = false
    # libpinyin requires an IBus configuration service. Use the distribution's
    # in-memory backend on the private guest bus, without a desktop profile.
    G_DBUS_DEBUG=message ibus-daemon --panel=disable --config='/usr/libexec/ibus-memconf --ibus' \
        --emoji-extension=disable >ibus.log 2>&1 &
    ibus_pid=$!
    until_ready ibus list-engine >engines.log 2>>ibus.log
    grep -q libpinyin engines.log
    # Private test HOME contains only the synthetic note. Record GTK's
    # input-context signals on the guest and export no message bodies.
    export G_DBUS_DEBUG=message
}
ime_signal() {
    tail -n "+$start" client.log | grep -aEq "member -> '$1'"
}
engine_events() {
    tail -n "+$engine_start" ibus.log | grep -aEc "member -> '$1'"
}
test_ibus() {
    unset G_DBUS_DEBUG
    stage="IBus engine $scale"
    # Select the engine on this private IBus connection. The CLI setter
    # may also invoke setxkbmap, which has no target on native Wayland.
    gdbus call --address "$(ibus address)" --dest org.freedesktop.IBus \
        --object-path /org/freedesktop/IBus --method org.freedesktop.IBus.SetGlobalEngine \
        libpinyin >>ibus.log 2>&1
    sleep 1
    selected=$(ibus engine)
    echo "Current IBus engine [$selected]"
    test "$selected" = libpinyin
    stage="preedit $scale"
    cat expected >committed
    printf '你好' >>committed
    key ctrl+End
    start=$(wc -l <client.log)
    start=$((start+1))
    engine_start=$(wc -l <ibus.log)
    engine_start=$((engine_start+1))
    for letter in n i h a o; do key "$letter"; done
    # The engine sends preedit and lookup updates to the IBus daemon.
    # Whether GTK also receives preedit signals depends on its capabilities.
    preedit=$(engine_events 'UpdatePreeditText(WithMode)?')
    lookup=$(engine_events UpdateLookupTable)
    test "$preedit" -ge 5
    test "$lookup" -ge 5
    if ime_signal CommitText; then exit 1; fi
    matches "$document" expected
    echo RILLMARK_WAYLAND_PREEDIT "$scale" "$preedit" "$lookup"
    stage="commit $scale"
    key space
    key ctrl+s
    until_ready ime_signal CommitText
    until_ready matches "$document" committed
    echo RILLMARK_WAYLAND_COMMIT "$scale" "$(sha256sum "$document" | cut -d' ' -f1)"
    stage="undo $scale"
    key ctrl+z
    key ctrl+s
    until_ready matches "$document" expected
    echo RILLMARK_WAYLAND_UNDO "$scale" "$(sha256sum "$document" | cut -d' ' -f1)"
    ibus exit
    wait "$ibus_pid" || true
    unset GTK_IM_MODULE GDK_BACKEND GSETTINGS_BACKEND
}
