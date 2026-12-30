"""Confirm local Persian and English OCR in the standalone binary."""
from pathlib import Path
import base64
import subprocess
import sys
import tempfile

fixture = Path(__file__).with_name('ocr.png.b64')
with tempfile.TemporaryDirectory(prefix='raha-image-') as tmp:
    image = Path(tmp) / 'fixture.png'
    image.write_bytes(base64.b64decode(fixture.read_bytes()))
    run = subprocess.run([str(Path(sys.argv[1]).resolve()), '--ocr-check', str(image)],
                         capture_output=True, encoding='utf-8', timeout=60, check=True)
    if not all(v in run.stdout for v in ('RAHA BRIDGE', '1234', 'سلام', 'ایران')):
        raise RuntimeError(f'Unexpected OCR result {run.stdout!r}')
    print('Local bilingual OCR passed')
