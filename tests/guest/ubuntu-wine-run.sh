set -eu
test "$(id -u)" = 1000
test -s /inputs/test-wine
test -s /inputs/windows/libunwind.dll
test "$(cat /inputs/arch)" = amd64
grep -q '^rillmark-wine /home/probe tmpfs ' /proc/mounts
echo RILLMARK_USER "$(id -u)"
export HOME=/home/probe USER=probe LOGNAME=probe DISPLAY=:99 XDG_RUNTIME_DIR=/run/user/1000
export WINEARCH=win64 WINEPREFIX="$HOME/wine" LC_ALL=C.UTF-8
export WINESERVER=/usr/lib/wine/wineserver64 WINELOADER=/usr/lib/wine/wine64
cd "$HOME"
test ! -e "$WINEPREFIX"
Xvfb :99 -nolisten tcp -screen 0 1024x768x24 -noreset &
xserver=$!
trap 'kill "$xserver" 2>/dev/null || true' EXIT
tries=0
while [ ! -S /tmp/.X11-unix/X99 ]; do
    test "$tries" -lt 30
    sleep 1
    tries=$((tries+1))
done
"$WINELOADER" --version
if [ -f /inputs/windows/setup.exe ]; then
    /bin/sh /inputs/test-setup
    exit 0
fi
if [ -f /inputs/windows/rename.exe ]; then
    test ! -e /inputs/windows/lib.exe
    test ! -e /inputs/windows/bin.exe
    timeout 480 "$WINELOADER" /inputs/windows/rename.exe --generated-files
    exit 0
fi
fail=0
for kind in lib bin; do
    set -- --test-threads=1 --exact
    while read -r name; do
        test -n "$name"
        set -- "$@" "$name"
    done <"/inputs/$kind.tests"
    test "$#" -ge 6
    echo RILLMARK_WINE_BEGIN "$kind"
    rc=0
    timeout 480 "$WINELOADER" "/inputs/windows/$kind.exe" "$@" >"$kind.out" 2>"$kind.err" || rc=$?
    cat "$kind.err"
    cat "$kind.out"
    printf '\n'
    echo RILLMARK_WINE_END "$kind" "$rc"
    df -k /home/probe
    if [ "$rc" != 0 ]; then fail=1; fi
done
test "$fail" = 0
echo RILLMARK_WINE_DONE
