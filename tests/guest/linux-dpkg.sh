# Only /init in the disposable, networkless guest invokes this script.
set -eu
test "$(id -u)" = 0
test -f /rillmark-dpkg-guest
test -s /rillmark.deb
test -s /rillmark.sha256
test -f /sample.md
cd /
case "$1" in
  unpack)
    # Do not fabricate dpkg statuses for manually extracted desktop libraries.
    test ! -e /var/lib/dpkg/status
    mkdir -p /var/lib/dpkg/info /var/lib/dpkg/updates /var/lib/dpkg/triggers /var/log
    touch /var/lib/dpkg/status /var/lib/dpkg/available
    test ! -L /usr/bin/dpkg
    test ! -L /usr/bin/dpkg-query
    test "$(/usr/bin/dpkg --print-architecture)" = "$(cat /rillmark.arch)"
    /usr/bin/dpkg --version
    sha256sum -c /rillmark-deb.sha256
    while read -r sum path; do
      test ! -e "$path" && test ! -L "$path" || exit 1
    done </rillmark.sha256
    /usr/bin/dpkg --unpack /rillmark.deb
    status=$(/usr/bin/dpkg-query -W -f '${Status}' rillmark)
    test "$status" = "install ok unpacked"
    test "$(/usr/bin/dpkg-query -W -f '${Version}' rillmark)" = "$(cat /rillmark.version)"
    test "$(/usr/bin/dpkg-query -W -f '${Architecture}' rillmark)" = "$(cat /rillmark.arch)"
    echo RILLMARK_DPKG_UNPACKED
    /usr/bin/dpkg-query -L rillmark >/rillmark.list
    while read -r sum path; do
      grep -Fxq "$path" /rillmark.list
      test -f "$path" && test ! -L "$path" || exit 1
    done </rillmark.sha256
    test -x /usr/bin/rillmark
    sha256sum -c /rillmark.sha256
    echo RILLMARK_DPKG_FILES_OK
    ;;
  remove)
    /usr/bin/dpkg --remove rillmark
    while read -r sum path; do
      test ! -e "$path" && test ! -L "$path" || exit 1
    done </rillmark.sha256
    echo RILLMARK_DPKG_REMOVED
    # Script-free packages without conffiles can disappear completely on remove.
    if grep -Fxq 'Package: rillmark' /var/lib/dpkg/status; then
      /usr/bin/dpkg --purge rillmark
    fi
    /usr/bin/dpkg-query -W -f '${Package}\n' >/rillmark.remaining
    test ! -s /rillmark.remaining
    test ! -e /var/lib/dpkg/info/rillmark.list
    for name in sample.md paged.md; do
      if [ -f "/$name" ]; then
        cmp "/$name" "/home/probe/$name"
      fi
    done
    echo RILLMARK_DPKG_CLEAN
    ;;
  *) exit 1 ;;
esac
