"""Celery task for "Generate speech for all scenes at once" batches (the rules live in services/speech_batch.py).

voice_speech_line runs on the ``speech`` queue, one task per script line, so the speech
worker's concurrency (ELEVENLABS_MAX_CONCURRENCY) is how many lines ElevenLabs speaks at once.
"""

from typing import Any, NoReturn

from core.celery_app import celery_app
from services.speech_batch import LINE_MAX_RETRIES, run_line_step, runs_on_celery


@celery_app.task(name="tasks.speech_tasks.voice_speech_line", bind=True, max_retries=LINE_MAX_RETRIES)
def voice_speech_line(self: Any, job_id: str) -> None:
    if not runs_on_celery(job_id):
        return  # the batch moved to the in-backend fallback while this task waited in Redis

    def retry_later(error: BaseException, delay: float) -> NoReturn:
        raise self.retry(exc=error, countdown=delay)

    run_line_step(job_id, self.request.retries, retry_later)
