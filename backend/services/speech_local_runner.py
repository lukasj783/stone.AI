"""Fallback for speech batches when Redis or the speech worker isn't running.

Lines are spoken on a thread pool inside the backend, ELEVENLABS_MAX_CONCURRENCY at a time,
the same limit the Celery speech worker uses. Progress is saved in the database exactly as
with Celery.

It can't survive the backend restarting (including uvicorn --reload after a code change): a
batch this process didn't start is reported as stopped, and "Retry failed" carries on from
there without paying again for lines that were already spoken. It also assumes one backend
process; run Redis and the workers when the backend runs with several processes.
"""

import logging
import threading
from collections import Counter
from collections.abc import Callable, Iterable
from concurrent.futures import ThreadPoolExecutor

from core.config import get_settings
from services import speech_batch as batches

logger = logging.getLogger(__name__)

Step = Callable[[str, int, batches.RetryLater], None]


class LocalSpeechRunner:
    """Runs line steps on a thread pool and knows which batches still have work here.

    A batch is live while one of its lines is queued, being spoken or waiting to be retried.
    """

    def __init__(
        self,
        step: Step = batches.run_line_step,
        concurrency: Callable[[], int] = lambda: get_settings().elevenlabs_max_concurrency,
    ) -> None:
        self._step = step
        self._concurrency = concurrency
        self._lock = threading.Lock()
        self._pool: ThreadPoolExecutor | None = None
        self._batch_of_job: dict[str, str] = {}
        self._work: Counter[str] = Counter()

    def _executor(self) -> ThreadPoolExecutor:
        with self._lock:
            if self._pool is None:
                self._pool = ThreadPoolExecutor(max_workers=max(1, self._concurrency()), thread_name_prefix="speech-line")
            return self._pool

    def start(self, batch_id: str, job_ids: Iterable[str]) -> None:
        """Queue these lines of the batch, in order."""
        job_ids = list(job_ids)
        with self._lock:
            for job_id in job_ids:
                self._batch_of_job[job_id] = batch_id
        for job_id in job_ids:
            self._submit(job_id, 0)

    def is_live(self, batch_id: str) -> bool:
        with self._lock:
            return self._work[batch_id] > 0

    def _begin(self, job_id: str) -> None:
        with self._lock:
            batch_id = self._batch_of_job.get(job_id)
            if batch_id:
                self._work[batch_id] += 1

    def _end(self, job_id: str) -> None:
        with self._lock:
            batch_id = self._batch_of_job.get(job_id)
            if batch_id and self._work[batch_id] > 0:
                self._work[batch_id] -= 1

    def _submit(self, job_id: str, attempt: int) -> None:
        self._begin(job_id)
        self._executor().submit(self._run, job_id, attempt)

    def _later(self, delay: float, job_id: str, attempt: int) -> None:
        """Queue the line again after ``delay`` seconds; the wait counts as live work."""
        self._begin(job_id)

        def resubmit() -> None:
            try:
                self._submit(job_id, attempt)
            finally:
                self._end(job_id)

        timer = threading.Timer(delay, resubmit)
        timer.daemon = True
        timer.start()

    def _run(self, job_id: str, attempt: int) -> None:
        try:
            self._step(job_id, attempt, lambda _error, delay: self._later(delay, job_id, attempt + 1))
        except Exception as error:  # noqa: BLE001 - a thread must not die silently
            logger.exception("Speech line job %s crashed", job_id)
            try:
                batches.set_job_failed(job_id, f"Stopped unexpectedly: {error}")
            except Exception:  # noqa: BLE001 - the database may be what failed
                logger.exception("Could not mark speech job %s failed", job_id)
        finally:
            self._end(job_id)


local_runner = LocalSpeechRunner()
