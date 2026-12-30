"""Build two standalone, ad-hoc signed macOS archives. Nothing is uploaded."""
import base64
import hashlib
import os
import plistlib
import re
import shutil
import subprocess
import tempfile
import zipfile
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
ARCHES = {"arm64": "aarch64-apple-darwin", "x86_64": "x86_64-apple-darwin"}
EXEC = "MacOS/Rillmark"
MEMBERS = (EXEC, "Info.plist", "Resources/Rillmark.icns",
           "Resources/THIRD-PARTY-NOTICES.txt", "_CodeSignature/CodeResources")


def release_env():
    env = os.environ.copy()
    paths = [(Path.home(), "/build/user"), (Path.cwd(), "/build/rillmark")]
    for name in ("CARGO_HOME", "RUSTUP_HOME"):
        if env.get(name):
            paths.append((Path(env[name]).resolve(), "/build/" + name.lower()))
    flags = [f"--remap-path-prefix={path}={dest}" for path, dest in paths]
    env["CARGO_ENCODED_RUSTFLAGS"] = "\x1f".join(flags)
    env["CARGO_PROFILE_RELEASE_STRIP"] = "symbols"
    return env


# Match recognizable credential shapes at word boundaries. An occurrence
# inside a regular word such as “disk-document” is not a token prefix.
CREDENTIAL = re.compile(
    rb"(?<![A-Za-z0-9])(?:sk-[A-Za-z0-9_-]{20,}|gh[pors]_[A-Za-z0-9]{30,}|"
    rb"github_pat_[A-Za-z0-9_]{30,}|AKIA[A-Z0-9]{16})"
    rb"|-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----"
)
WIDE_HINTS = tuple(word.encode("utf-16le") for word in ("sk-", "gh", "github_pat_", "AKIA", "-----BEGIN "))


def reject_local(label, data):
    values = ["/Users/", "/private/var/folders/", "/var/folders/", "/private/tmp/",
              "/Volumes/", str(Path.home()), str(ROOT)]
    for path in values:
        if len(path) > 1 and any(path.encode(codec) in data for codec in ("utf-8", "utf-16le")):
            raise ValueError(f"Local path in {label}")

    if CREDENTIAL.search(data) or (
        any(prefix in data for prefix in WIDE_HINTS)
        and any(CREDENTIAL.search(m[0][::2]) for m in re.finditer(rb"(?:[ -~]\x00){20,}", data))
    ):
        # Never echo a match or its surrounding bytes to a build log.
        raise ValueError(f"Possible credential in {label}")


def check_editor(page):
    reject_local("editor", page)
    modules = re.findall(rb"readModule\('([a-zA-Z0-9+/=]+)'\)", page)
    if len(modules) != 2:
        raise ValueError("Expected decoder and editor modules")
    decoder, core = (base64.b64decode(s, validate=True) for s in modules)
    for module in (decoder, zlib.decompress(core)):
        if not module.startswith(b"\0asm"):
            raise ValueError("Invalid WebAssembly payload")
        reject_local("WebAssembly", module)


def file_name(version, arch):
    if arch not in ARCHES or not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise ValueError("Invalid release name")
    return f"Rillmark-{version}-macOS-{arch}.zip"


def archive(contents, dest):
    # Do not import filesystem attributes, Finder metadata, or unrelated files.
    with zipfile.ZipFile(dest, "x") as z:
        for name in MEMBERS:
            path = contents / name
            if path.resolve() != path.absolute() or not path.is_file():
                raise ValueError(f"Unexpected member: {name}")
            body = path.read_bytes()
            if not body:
                raise ValueError(f"Empty member: {name}")
            reject_local(name, body)
            item = zipfile.ZipInfo("Rillmark.app/Contents/" + name)
            item.create_system = 3
            item.external_attr = (0o100755 if name == EXEC else 0o100644) << 16
            z.writestr(item, body, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)


def verify(bundle, arch, page):
    exe = bundle / "Contents" / EXEC
    if subprocess.check_output(["lipo", "-archs", exe], text=True).strip() != arch:
        raise ValueError("Wrong or multiple architectures")
    if not os.access(exe, os.X_OK) or exe.read_bytes().count(page) != 1:
        raise ValueError("Missing executable or wrong embedded editor")
    subprocess.run(["codesign", "--verify", "--deep", "--strict", bundle], check=True)


def package(folder, version, arch, page):
    work = folder / arch
    app = work / "Rillmark.app"
    contents = app / "Contents"
    (contents / "MacOS").mkdir(parents=True)
    (contents / "Resources").mkdir()
    shutil.copyfile(ROOT / "mac/Info.plist", contents / "Info.plist")
    shutil.copyfile(folder / "Rillmark.icns", contents / "Resources/Rillmark.icns")
    shutil.copyfile(DIST / "THIRD-PARTY-NOTICES.txt", contents / "Resources/THIRD-PARTY-NOTICES.txt")
    exe = ROOT / "native/target" / ARCHES[arch] / "release/rillmark-native"
    shutil.copyfile(exe, contents / EXEC)
    (contents / EXEC).chmod(0o755)
    subprocess.run(["codesign", "--force", "--sign", "-", "--timestamp=none", app], check=True)
    verify(app, arch, page)
    output = folder / file_name(version, arch)
    archive(contents, output)
    check = work / "check"
    subprocess.run(["ditto", "-x", "-k", output, check], check=True)
    verify(check / app.name, arch, page)
    return output


def main():
    os.chdir(ROOT)
    env = release_env()
    version = plistlib.loads(Path("mac/Info.plist").read_bytes())["CFBundleShortVersionString"]
    for manifest in ("Cargo.toml", "native/Cargo.toml"):
        if f'version = "{version}"' not in Path(manifest).read_text().splitlines():
            raise ValueError(f"Version mismatch in {manifest}")
    subprocess.run(["python3", "-B", "tools/notices.py"], env=env, check=True)
    subprocess.run(["bash", "build.sh"], env=env, check=True)
    page = (DIST / "index.html").read_bytes()
    check_editor(page)
    with tempfile.TemporaryDirectory(dir=DIST) as tmp:
        folder = Path(tmp)
        subprocess.run(["sh", "mac/build-icon.sh", folder / "Rillmark.icns"], check=True)
        outputs = []
        for arch, target in ARCHES.items():
            subprocess.run(["cargo", "+1.99.1", "build", "--locked", "--release",
                            "--manifest-path", "native/Cargo.toml", "--target", target],
                           env=env, check=True)
            outputs.append(package(folder, version, arch, page))
        for output in outputs:
            print(hashlib.sha256(output.read_bytes()).hexdigest(), " ", output.name, sep="")
            output.replace(DIST / output.name)


if __name__ == "__main__":
    main()
