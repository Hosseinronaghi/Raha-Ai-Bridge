"""Build the complete win-x64 kit. Run after tools/build.cjs from a clean, tracked source checkout."""
from pathlib import Path
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import zipfile

root = Path(__file__).resolve().parent.parent
os.chdir(root)
version = json.loads(Path('package.json').read_text('utf-8'))['version']
name = f'Raha-AI-Bridge-{version}-Windows-x64'
target = Path('dist') / (name + '.zip')
license_path = Path(sys.argv[1]).resolve()
if 'Node.js' not in license_path.read_text('utf-8') or not Path('dist/Raha.exe').is_file():
    sys.exit('Pass the matching Node.js LICENSE, and build dist/Raha.exe first.')


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def files(path):
    return sorted(p for p in path.rglob('*') if p.is_file())


with tempfile.TemporaryDirectory(prefix='raha-package-') as tmp:
    dest = Path(tmp) / name
    dest.mkdir()
    tracked = subprocess.check_output(['git', 'ls-files', '-z']).decode('utf-8').split('\0')
    for item in tracked:
        if not item or item.startswith(('.github/', 'distribution/', 'android/')):
            continue
        src = root / item
        if src.is_symlink() or not src.is_file():
            raise ValueError(item)
        path = dest / item
        path.parent.mkdir(parents=True, exist_ok=True)
        if item.endswith(('.cmd', '.ps1')):
            path.write_bytes(src.read_bytes().replace(b'\r\n', b'\n').replace(b'\n', b'\r\n'))
        else:
            shutil.copyfile(src, path)
    shutil.copyfile(license_path, dest / 'NODE-LICENSE.txt')
    shutil.copyfile('dist/Raha.exe', dest / 'Raha.exe')
    npm = shutil.which('npm.cmd' if os.name == 'nt' else 'npm')
    subprocess.run([npm, 'ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'],
                   cwd=dest, check=True)
    for code in ('fas', 'eng'):
        assert (dest / 'node_modules' / '@tesseract.js-data' / code / '4.0.0' /
                (code + '.traineddata.gz')).is_file()
    if os.name == 'nt':
        subprocess.run([sys.executable, str(dest/'tools/check-ocr.py'), str(dest/'Raha.exe')],
                       cwd=dest, check=True, timeout=90)
    (dest / 'SHA256SUMS.txt').write_text(''.join(
        f'{digest(p)}  {p.relative_to(dest).as_posix()}\n' for p in files(dest)), encoding='utf-8')
    with zipfile.ZipFile(target, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=7) as archive:
        for path in files(dest):
            archive.write(path, path.relative_to(tmp))
with zipfile.ZipFile(target) as archive:
    if archive.testzip() is not None:
        raise RuntimeError('damaged release')
checksum = f'{digest(target)}  {target.name}\n'
target.with_suffix('.zip.sha256').write_text(checksum, encoding='ascii')
print(checksum)
