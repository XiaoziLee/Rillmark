"""Verify the actual package and optionally exercise isolated editor CLIs."""
import argparse
import json
import os
from pathlib import Path
from runpy import run_path
import subprocess
from tempfile import TemporaryDirectory
import xml.etree.ElementTree as et
from zipfile import ZipFile

tool = run_path(str(Path(__file__).resolve().parents[1] / 'tools/vsix.py'))


def verify(path):
    assert path.read_bytes() == tool['build']() == tool['build']()
    with ZipFile(path) as package:
        assert package.testzip() is None
        assert len(package.infolist()) == 6
        info = json.loads(package.read('extension/package.json'))
        for name in tool['FILES']:
            assert package.read('extension/'+name) == (tool['SRC'] / name).read_bytes()
        et.fromstring(package.read('[Content_Types].xml'))
        manifest = et.fromstring(package.read('extension.vsixmanifest'))
        identity = manifest.find('.//{*}Identity')
        for key, value in [('Id','name'), ('Publisher','publisher'), ('Version','version')]:
            assert identity.attrib[key] == info[value]
        for item in manifest.findall('.//{*}Asset'):
            assert item.attrib['Path'] in package.namelist()
    return info['publisher']+'.'+info['name'], info['version']


def isolated(cli, path, name, version):
    if not cli.is_absolute() or not cli.is_file():
        raise ValueError('Expected the absolute path of an installed editor CLI')
    with TemporaryDirectory(prefix='rillmark-vsix-') as tmp:
        root = Path(tmp)
        data, exts = root/'profile', root/'extensions'
        (data/'User').mkdir(parents=True)
        (data/'User/settings.json').write_text(json.dumps({
            'telemetry.telemetryLevel':'off', 'update.mode':'none',
            'extensions.autoUpdate':False, 'extensions.autoCheckUpdates':False
        }))
        env = {k:v for k,v in os.environ.items() if not k.startswith(('VSCODE_', 'CURSOR_'))}
        env.update(HOME=tmp, XDG_CONFIG_HOME=tmp, XDG_CACHE_HOME=tmp)

        def invoke(*args):
            return subprocess.run([str(cli), '--user-data-dir',str(data),'--extensions-dir',str(exts),
                                   '--disable-telemetry', *args], cwd=tmp, env=env, text=True,
                                  timeout=60, check=True, stdout=subprocess.PIPE).stdout

        assert name not in invoke('--list-extensions')
        invoke('--install-extension',str(path))
        assert name+'@'+version in invoke('--list-extensions','--show-versions').splitlines()
        assert len(list(exts.glob(name+'-*/extension.js'))) == 1
        invoke('--uninstall-extension',name)
        assert name not in invoke('--list-extensions')
        print(cli.name, 'isolated install, version and uninstall OK')


if __name__=='__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--cli', action='append', type=Path, default=[])
    parser.add_argument('--vsix', type=Path, default=tool['DEST'])
    args = parser.parse_args()
    target = args.vsix.resolve()
    extension, release = verify(target)
    print('Verified reproducible VSIX', extension, release)
    for cli in args.cli:
        isolated(cli,target,extension,release)
