"""No Telegram calls. All state is in a temporary directory."""
import os
from pathlib import Path
import sys
import tempfile
import time
import unittest
import uuid
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from bridge import ready


@unittest.skipIf(os.name == 'nt', 'Hatch scheduler runs on Linux')
class TestMuse(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.root = Path(d.name)
        self.q = self.root / 'queue'
        ready(self.root)
        self.rid = str(uuid.uuid4())
        self.file = self.q / 'requests' / (self.rid+'.json')
        self.file.write_text('{}')

    def test_claim(self):
        self.assertEqual(ready(self.root), [self.rid])
        self.assertEqual(ready(self.root, True), [self.rid])
        self.assertEqual(ready(self.root, True), [])

    def test_recovery(self):
        ready(self.root, True)
        old = time.time()-700
        os.utime(self.q/'claims'/(self.rid+'.claim'), (old, old))
        self.assertEqual(ready(self.root, True), [self.rid])

    def test_pending(self):
        self.file.write_text('{"media_pending":true}')
        self.assertEqual(ready(self.root, True), [])

    def test_answered(self):
        (self.q/'replies'/self.file.name).write_text('{}')
        self.assertEqual(ready(self.root, True), [])


if __name__ == "__main__":
    unittest.main()
