# Run only from ubuntu-wine-run.sh inside the offline throwaway guest.
set -eu
test "$(id -u)" = 1000
test "$WINEPREFIX" = /home/probe/wine
test ! -e "$WINEPREFIX"
grep -q '^rillmark-wine /home/probe tmpfs ' /proc/mounts
test -s /inputs/windows/setup.exe
test ! -e /inputs/windows/lib.exe
test ! -e /inputs/windows/bin.exe
test ! -e /inputs/windows/rename.exe
profile="$WINEPREFIX/drive_c/users/probe/AppData"
app="$profile/Local/Programs/Rillmark"
link="$profile/Roaming/Microsoft/Windows/Start Menu/Programs/Rillmark.lnk"
hash_file(){
    test -f "$1" && test ! -L "$1" && test -s "$1" || exit 1
    sha256sum "$1" | cut -d ' ' -f1
}
run_setup(){
    expected=$1
    step=$2
    shift 2
    code=0
    timeout 480 "$WINELOADER" /inputs/windows/setup.exe /CurrentUser /S "$@" >"$step.out" 2>"$step.err" || code=$?
    tail -n 14 "$step.err"
    echo RILLMARK_SETUP_STEP "$step" "$code"
    test "$code" = "$expected"
}
printf '# 文稿\r\n\r\n未修改 🍏\r\n' >"$HOME/fixture.md"
original=$(hash_file "$HOME/fixture.md")
check_registry(){
    if [ -s /inputs/windows/associations.exe ]; then
        timeout 480 "$WINELOADER" /inputs/windows/associations.exe "$1" >"$1.log"
        cat "$1.log"
    fi
}
if [ -s /inputs/windows/associations.exe ]; then
    check_registry clean
    run_setup 0 install /OpenWith /NewMarkdown /FolderMenu
    check_registry installed
else
    run_setup 0 install
fi
check_payload(){
    test -d "$app" && test ! -L "$app"
    (cd "$app"; sha256sum --quiet -c /inputs/payload.sha256)
    test "$(cat "$app/rillmark-taskbar.id")" = Local.Rillmark.Desktop.User
    shortcut=$(hash_file "$link")
    test -n "$shortcut" && test "$shortcut" = "$(hash_file "$app/start-menu.original")"
}
check_payload
echo RILLMARK_SETUP_PAYLOAD "$(hash_file /inputs/payload.sha256)"
echo RILLMARK_SETUP_LINK "$shortcut"
# An unknown file belongs to the user, even in the install folder.
cp "$HOME/fixture.md" "$app/notes.md"
run_setup 1 refuse /Uninstall
check_payload
test "$(hash_file "$app/notes.md")" = "$original"
mv "$app/notes.md" "$HOME/kept.md"
echo RILLMARK_SETUP_EXTRA "$original"
run_setup 0 uninstall /Uninstall
check_registry removed
test ! -e "$app" && test ! -L "$app" || exit 1
test ! -e "$link" && test ! -L "$link" || exit 1
test "$(hash_file "$HOME/kept.md")" = "$original"
test "$(hash_file "$HOME/fixture.md")" = "$original"
echo RILLMARK_SETUP_DONE "$original"
