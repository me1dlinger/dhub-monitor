"""Cross-process advisory locks.

Two callers need mutual exclusion:

* every refresh run (manual or scheduled), so two runs never overlap;
* the scheduler itself, so a multi-worker deployment still schedules once.

On POSIX the kernel releases ``flock`` locks when the owning process exits, so a
crash, a kill -9 or a container restart can never leave a stale lock behind.
Platforms without ``fcntl`` fall back to atomic ``O_CREAT | O_EXCL`` creation
with an mtime-based staleness window.
"""

import os
import time
import uuid

try:  # POSIX
    import fcntl
except ImportError:  # pragma: no cover - Windows fallback
    fcntl = None


class FileLock:
    """Exclusive lock held for the lifetime of an operation.

    ``acquire()`` returns ``False`` when another process holds the lock; the
    caller then skips its work instead of queuing.
    """

    def __init__(self, path, stale_seconds=3600):
        self.path = path
        self.stale_seconds = max(60, int(stale_seconds))
        self.acquired = False
        self._fd = None

    # -- fallback helpers (no fcntl) ---------------------------------------
    def _is_stale(self):
        try:
            mtime = os.path.getmtime(self.path)
        except OSError:
            return False
        return (time.time() - mtime) > self.stale_seconds

    def _ensure_dir(self):
        directory = os.path.dirname(self.path)
        if directory:
            os.makedirs(directory, exist_ok=True)

    # -- public API --------------------------------------------------------
    def acquire(self):
        self._ensure_dir()
        if fcntl is not None:
            fd = os.open(self.path, os.O_CREAT | os.O_RDWR, 0o644)
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except OSError:
                os.close(fd)
                return False
            try:
                os.ftruncate(fd, 0)
                os.write(fd, f'{os.getpid()} {time.time()} {uuid.uuid4().hex}'.encode('ascii'))
            except OSError:
                pass
            self._fd = fd
            self.acquired = True
            return True

        # Windows / platforms without flock: one retry clears a stale file.
        for _ in range(2):
            try:
                fd = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            except FileExistsError:
                if self._is_stale():
                    try:
                        os.remove(self.path)
                    except OSError:
                        pass
                    continue
                return False
            try:
                os.write(fd, f'{os.getpid()} {time.time()} {uuid.uuid4().hex}'.encode('ascii'))
            finally:
                os.close(fd)
            self._fd = None
            self.acquired = True
            return True
        return False

    def release(self):
        if not self.acquired:
            return
        self.acquired = False
        if self._fd is not None:
            try:
                os.close(self._fd)
            except OSError:
                pass
            self._fd = None
            return
        try:
            os.remove(self.path)
        except OSError:
            pass

    def __enter__(self):
        return self.acquire()

    def __exit__(self, *exc_info):
        self.release()
        return False
