"""In-process scheduler wiring.

The web process owns the schedule: starting the application is enough to start
collection, so a container or server restart can never leave the scheduler
behind. ``EMBEDDED_SCHEDULER`` no longer exists — there is no second process to
keep in sync.

If a deployment starts several worker processes, only the one that wins the
process-lifetime lock in ``SCHEDULER_LOCK_PATH`` schedules; the others keep
serving HTTP.
"""

import atexit
import logging
from datetime import datetime, timedelta

from apscheduler.events import EVENT_JOB_ERROR
from apscheduler.triggers.cron import CronTrigger
from apscheduler.triggers.interval import IntervalTrigger

from config import (
    LOCAL_TZ,
    REFRESH_CRON,
    REFRESH_INTERVAL_HOURS,
    SCHEDULER_LOCK_PATH,
    iso_now,
    now_local,
)
from database import get_state, set_state
from lock import FileLock
from refresh import run_refresh

logger = logging.getLogger(__name__)
# The job-registration chatter is not useful in production logs; real job
# failures surface through the error listener below.
logging.getLogger('apscheduler').setLevel(logging.WARNING)

HEARTBEAT_SECONDS = 60

_leader = None
_background = None


def build_trigger():
    """Prefer on-the-hour scheduling; fall back to a plain interval.

    * ``REFRESH_CRON`` wins when set.
    * Otherwise, when the interval divides 24 evenly we fire on the hour
      (e.g. every 2h -> 00:00, 02:00, ... 22:00).
    * Otherwise (5h, 7h, ...) an interval trigger anchored to startup is used.
    """
    if REFRESH_CRON:
        return CronTrigger.from_crontab(REFRESH_CRON, timezone=LOCAL_TZ)
    if 24 % REFRESH_INTERVAL_HOURS == 0:
        return CronTrigger(hour=f'*/{REFRESH_INTERVAL_HOURS}', minute=0, timezone=LOCAL_TZ)
    return IntervalTrigger(hours=REFRESH_INTERVAL_HOURS)


def heartbeat():
    set_state('scheduler_heartbeat', iso_now())


def scheduled_refresh():
    run_refresh('scheduled')
    heartbeat()


def needs_initial_refresh():
    last = get_state('last_refresh_at')
    if not last:
        return True
    try:
        last_dt = datetime.fromisoformat(last)
    except ValueError:
        return True
    return now_local().replace(tzinfo=None) - last_dt >= timedelta(hours=REFRESH_INTERVAL_HOURS)


def configure(scheduler):
    """Register the refresh and heartbeat jobs on ``scheduler``."""
    set_state('scheduler_started_at', iso_now())
    set_state('scheduler_interval_hours', REFRESH_INTERVAL_HOURS)
    heartbeat()

    scheduler.add_job(
        scheduled_refresh,
        build_trigger(),
        id='refresh',
        max_instances=1,
        coalesce=True,
        misfire_grace_time=3600,
        replace_existing=True,
    )
    scheduler.add_job(
        heartbeat,
        IntervalTrigger(seconds=HEARTBEAT_SECONDS),
        id='heartbeat',
        max_instances=1,
        coalesce=True,
        misfire_grace_time=HEARTBEAT_SECONDS,
        replace_existing=True,
    )
    if needs_initial_refresh():
        logger.info('no recent refresh found, scheduling one shortly after startup')
        scheduler.add_job(
            scheduled_refresh,
            'date',
            run_date=now_local() + timedelta(seconds=5),
            id='initial_refresh',
            replace_existing=True,
        )
    return scheduler


def _on_job_error(event):
    logger.error('scheduled job %s failed: %r', event.job_id, event.exception)


def acquire_leadership():
    """Become the process allowed to run scheduled refreshes."""
    global _leader
    if _leader is not None:
        return True
    lock = FileLock(SCHEDULER_LOCK_PATH, stale_seconds=300)
    if not lock.acquire():
        return False
    _leader = lock
    return True


def start_background():
    """Start the refresh scheduler inside the current process (idempotent)."""
    global _background
    if _background is not None:
        return _background
    if not acquire_leadership():
        logger.warning(
            'scheduler lock %s is held by another process; this worker serves HTTP only',
            SCHEDULER_LOCK_PATH,
        )
        return None

    from apscheduler.schedulers.background import BackgroundScheduler

    scheduler = BackgroundScheduler(timezone=LOCAL_TZ)
    try:
        configure(scheduler)
        scheduler.add_listener(_on_job_error, EVENT_JOB_ERROR)
        scheduler.start()
    except Exception:
        logger.exception('failed to start the scheduler')
        _leader.release()
        _leader = None
        raise

    _background = scheduler
    atexit.register(_shutdown)
    logger.info('scheduler started in-process; refreshing every %s hour(s)', REFRESH_INTERVAL_HOURS)
    return scheduler


def _shutdown():
    global _background, _leader
    scheduler, _background = _background, None
    if scheduler is not None:
        try:
            scheduler.shutdown(wait=False)
        except Exception:  # pragma: no cover - shutdown races
            pass
    if _leader is not None:
        try:
            _leader.release()
        except Exception:  # pragma: no cover - shutdown races
            pass
        _leader = None


def scheduler_running():
    """Whether this process currently owns and runs the scheduler."""
    return _background is not None and _background.running


def next_refresh_at():
    """Local ISO timestamp of the next scheduled collection, if known."""
    if _background is None:
        return None
    job = _background.get_job('refresh')
    run_at = getattr(job, 'next_run_time', None)
    if run_at is None:
        return None
    return run_at.astimezone(LOCAL_TZ).replace(tzinfo=None).isoformat(timespec='seconds')
