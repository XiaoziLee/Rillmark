# Run as root in the Ubuntu Base chroot within the disposable Linux guest.
set -eu
test "$(id -u)" = 0
test -s /inputs/packages.sha256
test -s /inputs/release.deb
test -s /inputs/editor-test
test -s /var/lib/dpkg/status
test ! -e /usr/bin/rillmark
cd /
export HOME=/root USER=root LOGNAME=root LC_ALL=C DEBIAN_FRONTEND=noninteractive
test "$(dpkg --print-architecture)" = "$(cat /inputs/arch)"
grep -Fxq 'VERSION_CODENAME=noble' /usr/lib/os-release
sha256sum --quiet -c /inputs/packages.sha256
echo RILLMARK_BASE_INPUTS_OK

# QEMU has no NIC. Give APT no repositories and only literal local DEBs.
# --no-download would suppress APT's local-file staging as well.
mkdir /inputs/empty-sources
touch /inputs/empty.list
offline_apt() {
    apt-get --no-install-recommends --no-remove -y \
        -o Dir::Etc::sourcelist=/inputs/empty.list -o Dir::Etc::sourceparts=/inputs/empty-sources \
        -o Dpkg::Use-Pty=0 "$@"
}

audit() {
    dpkg --audit >/inputs/audit
    cat /inputs/audit
    test ! -s /inputs/audit
    offline_apt check
}

audit
offline_apt install /inputs/pool/*.deb
audit
echo RILLMARK_BASE_APT_OK
useradd --no-create-home -U -u 1000 -s /bin/sh probe
install -d -m 700 -o probe -g probe /home/probe /run/user/1000
if [ -f /inputs/large-edit.block ]; then
    # Keep the 100 MiB test file and the editor's save staging area
    # separate from the Ubuntu Base initramfs capacity. Guest RAM only.
    test ! -L /home/probe
    test -z "$(ls -A /home/probe)"
    mount -t tmpfs -o size=512m,nodev,nosuid,mode=0700,uid=1000,gid=1000 rillmark-large-edit /home/probe
fi
install -d -m 1777 /tmp/.X11-unix
setpriv --reuid=probe --regid=probe --clear-groups /bin/sh -c \
    'printf "# Markdown\r\n\n" >/home/probe/keep.md'
sha256sum /home/probe/keep.md >/inputs/keep.sha256

install_editor() {
    prefix="/inputs/$1"
    dpkg -i "$prefix.deb"
    test "$(dpkg-query -W -f '${Status}' rillmark)" = "install ok installed"
    test "$(dpkg-query -W -f '${Version}' rillmark)" = "$(cat "$prefix.version")"
    test "$(dpkg-query -W -f '${Architecture}' rillmark)" = "$(cat /inputs/arch)"
    dpkg-query -L rillmark >/inputs/files
    : >/inputs/required.sha256
    while read -r hash path; do
        # Ubuntu Base excludes ordinary documentation. Keep its policy
        # intact and expose this difference in the serial evidence.
        if [ "$path" = /usr/share/doc/rillmark/THIRD-PARTY-NOTICES.txt ] &&
                [ ! -e "$path" ] && [ ! -L "$path" ] &&
                grep -Fxq 'path-exclude=/usr/share/doc/*' /etc/dpkg/dpkg.cfg.d/excludes; then
            echo RILLMARK_DOC_FILTER "$1"
            continue
        fi
        if ! grep -Fxq "$path" /inputs/files || [ ! -f "$path" ] || [ -L "$path" ]; then
            echo "Missing package file $path"
            exit 1
        fi
        printf '%s  %s\n' "$hash" "$path" >>/inputs/required.sha256
    done <"$prefix.sha256"
    test -x /usr/bin/rillmark
    sha256sum -c /inputs/required.sha256 /inputs/keep.sha256
    if dpkg --compare-versions "$(cat "$prefix.version")" ge 0.19.0; then
        test -s /usr/share/doc/rillmark/copyright
        grep -Fxq /usr/share/doc/rillmark/copyright /inputs/files
        echo RILLMARK_COPYRIGHT_OK "$1"
    fi
    desktop-file-validate /usr/share/applications/local.rillmark.editor.desktop
    grep -Fq 'local.rillmark.editor.desktop' /usr/share/applications/mimeinfo.cache
    audit
}

if [ -f /inputs/previous.deb ]; then
    dpkg --compare-versions "$(cat /inputs/previous.version)" lt "$(cat /inputs/release.version)"
    install_editor previous
    echo RILLMARK_BASE_PREVIOUS_OK
fi
install_editor release
echo RILLMARK_BASE_INSTALLED

# Both Xvfb and the real unmodified editor run as UID 1000.
touch /rillmark-edit-guest
# A minimal image ships an empty machine-id. Our guest boots directly
# into the test init, so systemd does not initialize it on first boot.
if [ ! -s /etc/machine-id ]; then
    test ! -L /etc/machine-id
    dbus-uuidgen >/etc/machine-id
fi
dbus-uuidgen --ensure=/etc/machine-id
setpriv --reuid=probe --regid=probe --clear-groups /bin/sh /inputs/check-editor
sha256sum /home/probe/edge.md >/inputs/edited.sha256
dpkg --remove rillmark
if grep -Fxq 'Package: rillmark' /var/lib/dpkg/status; then
    dpkg --purge rillmark
fi
while read -r hash path; do
    test ! -e "$path" && test ! -L "$path" || exit 1
done </inputs/release.sha256
test ! -e /var/lib/dpkg/info/rillmark.list
if grep -Fxq 'Package: rillmark' /var/lib/dpkg/status; then exit 1; fi
if grep -Fq 'local.rillmark.editor.desktop' /usr/share/applications/mimeinfo.cache; then exit 1; fi
audit
sha256sum -c /inputs/keep.sha256 /inputs/edited.sha256
echo RILLMARK_BASE_REMOVED_OK
