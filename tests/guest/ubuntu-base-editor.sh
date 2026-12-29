set -eu
test "$(id -u)" = 1000
test -x /inputs/editor-test
echo RILLMARK_USER "$(id -u)"
export HOME=/home/probe USER=probe LOGNAME=probe DISPLAY=:99 XDG_RUNTIME_DIR=/run/user/1000
cd "$HOME"
if [ -f /inputs/large-edit.block ]; then
    grep -q '^rillmark-large-edit /home/probe tmpfs ' /proc/mounts
    test "$(df -k --output=size "$HOME" | tail -1 | tr -d ' ')" = 524288
    echo RILLMARK_LARGE_HOME tmpfs_kib=524288
fi
Xvfb :99 -nolisten tcp -screen 0 1280x900x24 -noreset &
xserver=$!
trap 'kill "$xserver" 2>/dev/null || true' EXIT
tries=0
while [ ! -S /tmp/.X11-unix/X99 ]; do
    test "$tries" -lt 30
    sleep 1
    tries=$((tries+1))
done
dbus-run-session -- /inputs/editor-test
if [ -x /inputs/wayland-test ]; then
    # Use a fresh bus and a dedicated X screen for the nested compositor.
    kill "$xserver"
    wait "$xserver" || true
    trap - EXIT
    dbus-run-session -- /inputs/wayland-test
fi
