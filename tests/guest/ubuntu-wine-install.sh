# Only the offline Ubuntu Base chroot inside the disposable amd64 guest.
set -eu
test "$(id -u)" = 0
test -s /inputs/packages.sha256
test -s /inputs/test-wine
test -s /inputs/windows/libunwind.dll
test -s /inputs/windows/lib.exe || test -s /inputs/windows/rename.exe || test -s /inputs/windows/setup.exe || exit 1
test "$(cat /inputs/arch)" = amd64
test "$(dpkg --print-architecture)" = amd64
test -s /var/lib/dpkg/status
grep -Fxq 'VERSION_CODENAME=noble' /usr/lib/os-release
cd /
export HOME=/root USER=root LOGNAME=root LC_ALL=C DEBIAN_FRONTEND=noninteractive
sha256sum --quiet -c /inputs/packages.sha256
echo RILLMARK_WINE_INPUTS_OK

mkdir /inputs/empty-sources
touch /inputs/empty.list
offline_apt() {
    apt-get --no-install-recommends --no-remove -y \
        -o Dir::Etc::sourcelist=/inputs/empty.list -o Dir::Etc::sourceparts=/inputs/empty-sources \
        -o Dpkg::Use-Pty=0 "$@"
}
offline_apt install /inputs/pool/*.deb
dpkg --audit >/inputs/audit
cat /inputs/audit
test ! -s /inputs/audit
offline_apt check
for package in wine64 libwine xvfb; do
    test "$(dpkg-query -W -f '${Status}' "$package")" = "install ok installed"
    dpkg-query -W "$package"
done
test -x /usr/lib/wine/wine64
test -x /usr/lib/wine/wineserver64
echo RILLMARK_WINE_APT_OK

useradd --no-create-home -U -u 1000 -s /bin/sh probe
install -d -m 700 /home/probe
# The initramfs root is capped at half of guest RAM. A Wine prefix copies
# many installed PE files. Give the disposable tester a separate bounded
# filesystem inside the same 3 GiB guest, without adding a disk.
mount -t tmpfs -o size=1152m,nodev,nosuid,mode=0700,uid=1000,gid=1000 rillmark-wine /home/probe
df -k / /home/probe
install -d -m 700 -o probe -g probe /run/user/1000
install -d -m 1777 /tmp/.X11-unix
setpriv --reuid=probe --regid=probe --clear-groups /bin/sh /inputs/test-wine
