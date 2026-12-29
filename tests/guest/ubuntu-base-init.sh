#!/usr/bin/busybox sh
# Early userspace only. All paths in this file are in the diskless guest.
export PATH=/usr/bin:/usr/sbin:/bin:/sbin
/usr/bin/busybox --install -s /usr/bin
(
    set -eu
    test -s /base.tar.gz
    test -s /inputs/check-package
    mkdir -p /dev /proc /sys /noble
    mount -t proc proc /proc
    mount -t devtmpfs devtmpfs /dev
    echo RILLMARK_KERNEL "$(uname -srmo)"
    # An ARM guest without an RTC starts in 1970. Use the image creation
    # time, within this guest only, before extracting real file timestamps.
    if [ "$(date +%s)" -lt 946684800 ]; then
        /usr/bin/busybox date -u -s "@$(cat /guest-epoch)"
    fi
    sha256sum -c /base.sha256
    /usr/bin/tar -xzpf /base.tar.gz --numeric-owner -C /noble
    test ! -e /noble/inputs
    mv /inputs /noble/inputs
    mount -t proc proc /noble/proc
    mount -t sysfs sysfs /noble/sys
    mount -t devtmpfs devtmpfs /noble/dev
    mkdir -p /noble/dev/pts /noble/dev/shm
    mount -t devpts devpts /noble/dev/pts
    mount -t tmpfs tmpfs /noble/dev/shm
    chmod 1777 /noble/dev/shm
    /usr/bin/busybox chroot /noble /bin/sh /inputs/check-package
)
result=$?
echo RILLMARK_EXIT "$result"
poweroff -f
