# Runs inside the diskless guest. There is no Rillmark DEB in this image.
set -eu
test "$(id -u)" = 1000
test "$HOME" = /home/probe
test -S /tmp/.X11-unix/X99
test ! -e /usr/bin/rillmark
test ! -e /usr/share/applications/local.rillmark.editor.desktop
echo RILLMARK_USER 1000
cd "$HOME"
echo RILLMARK_PORTABLE_ARCHIVE "$(sha256sum /portable.tar.gz | cut -d' ' -f1)"
mkdir '试用 副本'
tar -xzf /portable.tar.gz -C '试用 副本'
dir="$HOME/试用 副本/改名 后"
mv '试用 副本/Rillmark' "$dir"
test -x "$dir/rillmark"
chmod -R a-w "$dir"
test ! -w "$dir"
(cd "$dir" && sha256sum -c /portable.sha256)
echo RILLMARK_PORTABLE_BINARY "$(sha256sum "$dir/rillmark" | cut -d' ' -f1)"

# The working directory deliberately differs from the executable directory.
dbus-run-session -- /usr/bin/rillmark-edit-test "$dir/rillmark"
for name in sample.md paged.md; do
    cp "/$name" "$name"
    dbus-run-session -- "$dir/rillmark" --measure-startup "$HOME/$name"
    cmp "/$name" "$name"
    echo RILLMARK_UNCHANGED "$name"
done
(cd "$dir" && sha256sum -c /portable.sha256)
test "$(find "$dir" -mindepth 1 | wc -l)" -eq 4
echo RILLMARK_PORTABLE_INTACT
