"""Fetch and verify Noble 24.04 build inputs without installing anything."""
import argparse
import concurrent.futures
import hashlib
import io
import lzma
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile

ARCHIVES = {
    "amd64": "https://archive.ubuntu.com/ubuntu",
    "arm64": "https://ports.ubuntu.com/ubuntu-ports",
}
KEY = "F6ECB3762474EDA9D21B7022871920D1991BC93C"
CHISEL = "https://raw.githubusercontent.com/canonical/chisel-releases/ubuntu-24.04/chisel.yaml"
PACKAGES = """libc6 libc6-dev libgcc-s1 libgcc-13-dev zlib1g zlib1g-dev
libgtk-3-0t64 libgtk-3-dev libglib2.0-0t64 libglib2.0-dev
libatk1.0-0t64 libatk1.0-dev libcairo2-dev libcairo2 libcairo-gobject2
libgdk-pixbuf-2.0-0 libgdk-pixbuf-2.0-dev libpango-1.0-0 libpango1.0-dev
libpangocairo-1.0-0 libharfbuzz-dev libharfbuzz0b libwayland-client0 libwayland-dev
libx11-dev libx11-6 libdbus-1-3 libdbus-1-dev libwebkit2gtk-4.1-0
libwebkit2gtk-4.1-dev libsoup-3.0-0 libsoup-3.0-dev libjavascriptcoregtk-4.1-0
libjavascriptcoregtk-4.1-dev""".split()
SOURCE = "pkgconf_1.8.1.orig.tar.xz"


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def get(url, path, sha=None):
    path = Path(path)
    if path.is_file() and (not sha or digest(path) == sha):
        return path
    with tempfile.NamedTemporaryFile(dir=path.parent) as temp:
        subprocess.run(["curl", "--proto", "=https", "--proto-redir", "=https",
                        "--fail", "--silent", "--show-error", "--location",
                        "--retry-all-errors", "--retry", "3", "--connect-timeout", "15", "--max-time", "120",
                        url, "-o", temp.name], check=True)
        if sha and digest(temp.name) != sha:
            raise ValueError(f"SHA-256 mismatch for {path.name}")
        path.write_bytes(Path(temp.name).read_bytes())
    return path


def keyring():
    home = Path("gnupg")
    home.mkdir(mode=0o700, exist_ok=True)
    os.environ["GNUPGHOME"] = str(home.resolve())
    yml = get(CHISEL, "chisel.yaml").read_text()
    key = re.search("-----BEGIN PGP PUBLIC KEY BLOCK-----.*?-----END PGP PUBLIC KEY BLOCK-----", yml, re.S)[0]
    asc = Path("archive-key.asc")
    asc.write_text("\n".join(line.strip() for line in key.splitlines())+"\n")
    gpg = ["gpg", "--no-options", "--batch"]
    fields = subprocess.check_output(gpg + ["--with-colons", "--show-keys", asc], text=True)
    if [line.split(":")[9] for line in fields.splitlines() if line.startswith("fpr:")] != [KEY]:
        raise ValueError("Unexpected Ubuntu archive key")
    ring = Path("archive-key.gpg").resolve()
    subprocess.run(gpg + ["--yes", "--output", ring, "--dearmor", asc], check=True)
    return ring


def verified_indexes(arch, ring):
    url = ARCHIVES[arch] + "/dists/noble/"
    release = get(url+"InRelease", arch+".InRelease")
    subprocess.run(["gpgv", "--keyring", ring, release], check=True)
    signed = release.read_text()
    if "Codename: noble\n" not in signed:
        raise ValueError("Expected Ubuntu 24.04 Noble release")
    def index(component, path):
        checksum = re.search(r"^ ([0-9a-f]{64})\s+\d+ "+re.escape(component)+"$", signed, re.M)[1]
        return lzma.open(get(url+component, path, checksum),"rt").read()

    if arch == "amd64":
        sources = index("main/source/Sources.xz","Sources.xz")
        pkgconf = sources.split("\nPackage: pkgconf\n")[1].split("\n\n")[0]
        sha = re.search(r"^ ([0-9a-f]{64}) \d+ "+re.escape(SOURCE)+"$", pkgconf, re.M)[1]
        get(ARCHIVES[arch]+"/pool/main/p/pkgconf/"+SOURCE, SOURCE, sha)
    files = {}
    for component, suffix in [("main","Packages"), ("universe","Universe")]:
        content = index(f"{component}/binary-{arch}/Packages.xz", f"{arch}.{suffix}.xz")
        for entry in content.split("\n\n"):
            name = entry.partition("\n")[0].removeprefix("Package: ")
            if name not in PACKAGES:
                continue
            path = re.search(r"^Filename: (pool/[^\n]+)$",entry,re.M)[1]
            sha = re.search(r"^SHA256: ([0-9a-f]{64})$",entry,re.M)[1]
            files[name] = (arch, path, sha)
    if missing := set(PACKAGES) - files.keys():
        raise ValueError(f"Missing packages for {arch}: {missing}")
    return files.values()


def fetch_deb(item):
    arch, path, sha = item
    local = Path(arch, Path(path).name)
    get(ARCHIVES[arch]+"/"+path, local, sha)
    return local


def extract(root, package):
    # Only the ABI, startup objects and pkg-config metadata. Never run a
    # maintainer script or copy an absolute symlink into the sysroot.
    data = subprocess.check_output(["tar", "xOf", package, "data.tar.*"])
    if data.startswith(b"\x28\xb5\x2f\xfd"):
        data = subprocess.check_output(["zstd","-dq"],input=data)
    with tarfile.open(fileobj=io.BytesIO(data),mode="r:*") as archive:
        for entry in archive:
            relative = Path(entry.name)
            if not (relative.parts[:2] in (("usr","lib"),("usr","lib64"))
                    and ".." not in relative.parts
                    and (relative.suffix in (".a",".o",".pc") or ".so" in relative.name)):
                continue
            target = root / relative
            target.parent.mkdir(parents=True,exist_ok=True)
            if entry.issym():
                link = Path(entry.linkname)
                resolved = root / link.relative_to("/") if link.is_absolute() else target.parent / link
                if not resolved.resolve().is_relative_to(root.resolve()):
                    raise ValueError(f"External link refused: {entry.name}")
                if not target.is_symlink():
                    target.symlink_to(os.path.relpath(resolved,target.parent))
            elif entry.isfile():
                if target.is_symlink():
                    raise ValueError("Cannot overwrite a symlink")
                with target.open("wb") as writer:
                    shutil.copyfileobj(archive.extractfile(entry),writer)


def setup(rows):
    for arch,path,sha in rows:
        package = Path(arch,Path(path).name)
        if digest(package)!=sha:
            raise ValueError("Package changed")
        root = Path("root-"+arch)
        extract(root, package)
        for directory in ["lib","lib64"]:
            if not (root/directory).is_symlink():
                (root/directory).symlink_to("usr/"+directory)
    tools=Path("pkgconf-1.8.1")
    if not (tools / "pkgconf").is_file():
        subprocess.run(["tar","xf",SOURCE],check=True)
        subprocess.run(["./configure", "--prefix="+str(Path("tools").resolve()), "--disable-shared"],cwd=tools,check=True)
        subprocess.run(["make","-j4"],cwd=tools,check=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("directory",type=Path)
    parser.add_argument("--extract",action="store_true")
    opts = parser.parse_args()
    opts.directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    mode = opts.directory.stat()
    if mode.st_uid != os.getuid() or mode.st_mode & 0o077 or opts.directory.is_symlink():
        parser.error("use a private directory created by mktemp -d")
    os.chdir(opts.directory)
    ring = keyring()
    rows=[]
    for arch in ARCHIVES:
        Path(arch).mkdir(exist_ok=True)
        rows.extend(verified_indexes(arch, ring))
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        jobs = {pool.submit(fetch_deb,row): row for row in rows}
        errors = []
        for job in concurrent.futures.as_completed(jobs):
            try:
                print("verified", job.result(),flush=True)
            except Exception as ex:
                errors.append(str(ex))
        if errors:
            sys.exit("\n".join(errors))
    if opts.extract:
        setup(rows)


if __name__ == "__main__":
    main()
