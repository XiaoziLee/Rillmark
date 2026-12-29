"""Check the two Cargo packages and Mac bundle, or set a new local version."""
import argparse
import plistlib
import re
import tomllib
from pathlib import Path


def bundle(version):
    if not re.fullmatch(r'(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)', version, re.ASCII):
        raise ValueError('Expected a numeric three-part version')
    return version.removeprefix('0.')


def cargo(text, name, version, target, lock):
    info = tomllib.loads(text)['package']
    entries = info if lock else [info]
    own = [pkg for pkg in entries if pkg.get('name') == name and 'source' not in pkg]
    if len(own) != 1 or own[0]['version'] != version:
        raise ValueError('Missing, duplicate or inconsistent local package ' + name)
    # A dependency can have precisely the same version as the application.
    # Match only the local package and check the whole parsed result.
    prefix = 'name = "' + name + '"\nversion = "'
    if text.count(prefix + version + '"') != 1:
        raise ValueError('Ambiguous package spelling ' + name)
    updated = text.replace(prefix + version + '"', prefix + target + '"')
    own[0]['version'] = target
    if tomllib.loads(updated)['package'] != info:
        raise ValueError('Unexpected change to another package')
    return updated


def plan(root, target=None):
    version = tomllib.loads((root/'Cargo.toml').read_text())['package']['version']
    if target is None:
        target = version
    changes = {}
    for directory, name in [(root, 'rillmark'), (root/'native', 'rillmark-native')]:
        for suffix in ['toml', 'lock']:
            path = directory / ('Cargo.' + suffix)
            changes[path] = cargo(path.read_text(), name, version, target, suffix == 'lock')
    path = root/'mac/Info.plist'
    text = path.read_text()
    info = plistlib.loads(text.encode())
    for key, old, new in [('CFBundleShortVersionString', version, target),
                          ('CFBundleVersion', bundle(version), bundle(target))]:
        tag = '<key>' + key + '</key><string>'
        if info[key] != old or text.count(tag + old + '</string>') != 1:
            raise ValueError('Inconsistent Mac bundle ' + key)
        text = text.replace(tag + old + '</string>', tag + new + '</string>')
    changes[path] = text
    return changes


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--set', dest='target')
    opts = parser.parse_args()
    files = plan(Path(__file__).resolve().parents[1], opts.target)
    if opts.target:
        for path, text in files.items():
            path.write_text(text)
    print('Cargo and macOS release versions consistent')
