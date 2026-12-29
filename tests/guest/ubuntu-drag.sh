# Only loaded by ubuntu-wayland.sh inside the temporary guest. All
# coordinates address the outer compositor. No X server in either client.
brightness() { DISPLAY=:98 /inputs/editor-test --weston-scroll "$scale" "$output" --brightness; }
dialog_state() {
    value=$(brightness) || return 1
    if [ "$value" != "${previous_sample:-}" ]; then
        echo "Backdrop $1 scale=$scale value=$value initial=$before"
        previous_sample=$value
    fi
    case "$1" in
        visible)
            modal=$value
            if [ $((before-modal)) -lt 5 ]; then consecutive=0; return 1; fi
            ;;
        dismissed)
            after=$value
            if [ $((after-modal)) -lt 5 ] || [ $((after-before)) -ge 5 ] ||
                    [ $((before-after)) -ge 5 ]; then consecutive=0; return 1; fi
            ;;
        *) return 2 ;;
    esac
    consecutive=$((consecutive+1))
    test "$consecutive" -ge 2
}
image_changed() {
    # Ignore earlier edits, in particular the paste before the RTF test.
    tail -n "+$((start+1))" client.log | grep -aFq ".set_title(\"• $document — Rillmark\")"
}
drag_file() {
    kind=$1
    stage="drag source $kind $scale"
    start=$(wc -l <client.log)
    : >source.log
    GDK_BACKEND=wayland WAYLAND_DEBUG=client timeout 25 /inputs/drag-source "$kind" >source.log 2>&1 &
    sender=$!
    until_ready grep -q 'SOURCE_READY' source.log
    sleep 1
    outer mousemove --window "$output" $((scale*70)) $((scale*70))
    sleep 0.4
    outer mousedown 1
    for xy in '105 85' '130 110' '170 180' '248 232' '392 278' '450 301' '470 312'; do
        set -- $xy
        outer mousemove --window "$output" $((scale*$1)) $((scale*$2))
        sleep 0.3
    done
    sleep 0.5
    outer mouseup 1
    stage="transfer $kind $scale"
    if ! wait "$sender"; then
        grep -E 'wl_(pointer|data_|region|surface.*input_region)' source.log | tail -n 22
        exit 1
    fi
    sleep 1
    tail -n "+$((start+1))" client.log >offer.log
    grep -E 'wl_data_source.*(send|dnd_finished)' source.log
    grep -E 'wl_data_(offer|device).*\.(enter|receive|drop|finish)\(' offer.log
    grep -q '^URI_SENT$' source.log
    grep -q '^DRAG_END$' source.log
    grep -Eq 'wl_data_device.*\.start_drag\(' source.log
    grep -Eq 'wl_data_device.*\.enter\(' offer.log
    grep -Eq 'wl_data_offer.*\.receive\("text/uri-list"' offer.log
    grep -Eq 'wl_data_device.*\.drop\(' offer.log
}
test_drop() {
    cp /inputs/drop.png '插图 1.png'
    cp /inputs/drop.rtf '导入 1.rtf'
    key ctrl+Home
    if [ "$(cat /inputs/arch)" = amd64 ]; then sleep 4; fi
    before=$(brightness)
    echo "Backdrop baseline scale=$scale initial=$before"
    drag_file rtf
    stage="import confirmation $scale"
    # A completed URI transfer is not evidence of a painted dialog.
    # Require two successive samples on both sides of the Escape event.
    consecutive=0
    until_ready dialog_state visible
    key Escape
    consecutive=0
    until_ready dialog_state dismissed
    echo "modal brightness $before $modal $after"
    test $((before-modal)) -ge 5
    test $((after-modal)) -ge 5
    test $((before-after)) -lt 5
    test $((after-before)) -lt 5
    key ctrl+a
    key ctrl+c
    until_ready clipboard_matches after-cancel expected
    matches "$document" expected
    matches '导入 1.rtf' /inputs/drop.rtf
    echo RILLMARK_WAYLAND_RTF "$scale" "$before" "$modal" "$after"
    key ctrl+Home
    drag_file png
    stage="image insertion $scale"
    until_ready image_changed
    stage="image save $scale"
    key ctrl+s
    until_ready grep -q 'data:image/png;base64,' "$document"
    printf '![插图 1](data:image/png;base64,%s)' "$(base64 -w 0 /inputs/drop.png)" >fragment
    offset=$(grep -boF "$(cat fragment)" "$document" | cut -d: -f1)
    test "$offset" -gt 0
    test "$offset" -lt "$(wc -c <expected)"
    {
        head -c "$offset" expected
        cat fragment
        tail -c "+$((offset+1))" expected
    } >inserted
    matches "$document" inserted
    matches '插图 1.png' /inputs/drop.png
    echo RILLMARK_WAYLAND_PNG "$scale" "$offset" "$(sha256sum inserted | cut -d' ' -f1)"
    stage="image undo $scale"
    key ctrl+z
    key ctrl+s
    until_ready matches "$document" expected
    echo RILLMARK_WAYLAND_RESTORED "$scale" "$(sha256sum expected | cut -d' ' -f1)"
}
