# Executed only by the disposable guest's /probe, under a non-root UID.
set -eu
test "$(id -u)" = 1000
test "$DISPLAY" = :99
test -S /tmp/.X11-unix/X99

# Sample only the editor, never the bus launcher or a renderer. VmHWM is
# the process high-water mark up to that sample. The last few milliseconds
# can be missed when the process exits, so this is a lower bound.
watch_editor() {
    samples=0 peak=0
    next=$((${start%.*}+15))
    while [ -r "/proc/$pid/status" ]; do
        comm= parent= high= state=
        while read -r key value unit; do
            case "$key" in
                Name:) comm=$value ;;
                State:) state=$value ;;
                PPid:) parent=$value ;;
                VmHWM:) test "$unit" = kB; high=$value; break ;;
            esac
        done 2>/dev/null <"/proc/$pid/status" || break
        if [ "$state" = Z ] || [ "$parent" != "$owner" ]; then break; fi
        if [ "$comm" = rillmark ] && [ -n "$high" ] && [ "$high" -gt 0 ]; then
            samples=$((samples+1))
            if [ "$high" -gt "$peak" ]; then peak=$high; fi
            read -r now unused </proc/uptime
            if [ "${now%.*}" -ge "$next" ]; then
                # Keep the slow serial port out of the normal launch path.
                # If a child hangs, retain its last native milestone.
                last=$(grep '^rillmark ' frame.log | tail -1)
                echo "startup-progress $now $state samples=$samples hwm_kib=$peak last=$last" >&2
                next=$(($next+15))
            fi
        fi
        sleep 0.05
    done
    echo RILLMARK_VMHWM "$samples" "$peak"
}

# The bus is already running. Wait on this specific executable while a
# sibling observes RSS. Write diagnostics to RAM, not to the slow serial
# port, until both process lifetime timestamps have been collected.
if [ "$#" -eq 1 ]; then
    owner=$$
    read -r start unused </proc/uptime
    /usr/bin/busybox timeout -k 5 120 /usr/bin/rillmark --measure-startup "$HOME/$1" >frame.log 2>&1 &
    pid=$!
    watch_editor >rss.log &
    observer=$!
    status=0
    wait "$pid" || status=$?
    read -r stop unused </proc/uptime
    wait "$observer"
    cat frame.log rss.log
    echo RILLMARK_REAL "$start" "$stop" "$status"
    exit "$status"
fi

fingerprint() {
    digest=$(sha256sum "$name")
    echo "$1" "$name" "$(stat -c %s "$name")" "${digest%% *}"
}

echo RILLMARK_USER "$(id -u)"
for name in $names; do
    set --
    while [ "$#" -lt 100 ]; do set -- "$@" "/startup/$name.block"; done
    cat "$@" >"$name"
    fingerprint RILLMARK_INPUT
done
round=1
while [ "$round" -le "$rounds" ]; do
    for name in $names; do
        echo RILLMARK_LAUNCH "$round" "$name"
        dbus-run-session -- /bin/sh /probe "$name"
        fingerprint RILLMARK_UNCHANGED
    done
    round=$((round+1))
done
