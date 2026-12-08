"""Runtime tests for the merged scheduler and the cross-process locks.

Run with ``python -m unittest discover -s python/tests`` from the repository
root (a virtualenv with ``python/requirements.txt`` installed).
"""

import os
import subprocess
import sys
import tempfile
import time
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

DATA_DIR = tempfile.mkdtemp(prefix='dhm-test-')
os.environ['DATA_DIR'] = DATA_DIR
os.environ.pop('AUTH_SECRET', None)
os.environ['REFRESH_INTERVAL'] = '6'

from config import DB_PATH, SCHEDULER_LOCK_PATH  # noqa: E402
from database import init_db, set_state  # noqa: E402
from lock import FileLock  # noqa: E402
import scheduling  # noqa: E402


class FileLockTest(unittest.TestCase):
    def test_second_holder_is_rejected_until_release(self):
        path = os.path.join(DATA_DIR, 'exclusive.lock')
        first = FileLock(path)
        second = FileLock(path)
        self.assertTrue(first.acquire())
        self.assertFalse(second.acquire())
        first.release()
        self.assertTrue(second.acquire())
        second.release()

    def test_lock_is_released_when_holder_dies(self):
        """A killed process must not leave a lock that blocks later runs."""
        path = os.path.join(DATA_DIR, 'crash.lock')
        code = (
            'import sys, time; sys.path.insert(0, %r); from lock import FileLock; '
            'lock = FileLock(%r); print("LOCKED" if lock.acquire() else "BUSY", flush=True); '
            'time.sleep(30)'
        ) % (ROOT, path)
        child = subprocess.Popen([sys.executable, '-c', code],
                                 stdout=subprocess.PIPE, text=True)
        try:
            self.assertEqual(child.stdout.readline().strip(), 'LOCKED')
            probe = FileLock(path)
            self.assertFalse(probe.acquire(), 'the child still holds the lock')
        finally:
            child.kill()
            child.wait(timeout=10)
            child.stdout.close()

        deadline = time.time() + 5
        acquired = False
        while time.time() < deadline:
            probe = FileLock(path)
            if probe.acquire():
                acquired = True
                probe.release()
                break
            time.sleep(0.1)
        self.assertTrue(acquired, 'flock must be released by process exit')


class SchedulerTest(unittest.TestCase):
    def setUp(self):
        init_db()
        scheduling._leader = None
        scheduling._background = None

    def tearDown(self):
        if scheduling._leader is not None:
            scheduling._leader.release()
            scheduling._leader = None

    def test_leader_is_exclusive(self):
        self.assertTrue(scheduling.acquire_leadership())
        other = FileLock(SCHEDULER_LOCK_PATH)
        self.assertFalse(other.acquire())

    def test_start_background_defers_to_existing_leader(self):
        other = FileLock(SCHEDULER_LOCK_PATH)
        self.assertTrue(other.acquire())
        try:
            self.assertIsNone(scheduling.start_background())
            self.assertFalse(scheduling.scheduler_running())
        finally:
            other.release()

    def test_initial_refresh_when_history_is_stale(self):
        set_state('last_refresh_at', '2000-01-01T00:00:00')
        self.assertTrue(scheduling.needs_initial_refresh())
        set_state('last_refresh_at', '2999-01-01T00:00:00')
        self.assertFalse(scheduling.needs_initial_refresh())


class StartupTest(unittest.TestCase):
    def test_importing_the_app_starts_the_scheduler(self):
        """The deployment entrypoint must keep collecting without a second process."""
        code = (
            'import sys; sys.path.insert(0, %r)\n'
            'import app\n'
            'import scheduling\n'
            'print("RUNNING", scheduling.scheduler_running())\n'
            'print("ONLINE", scheduling.next_refresh_at() is not None)\n'
        ) % ROOT
        env = dict(os.environ, DATA_DIR=tempfile.mkdtemp(prefix='dhm-start-'))
        result = subprocess.run([sys.executable, '-c', code], capture_output=True,
                                text=True, env=env, timeout=60)
        self.assertIn('RUNNING True', result.stdout, result.stderr)
        self.assertIn('ONLINE True', result.stdout, result.stderr)


if __name__ == '__main__':
    unittest.main()
