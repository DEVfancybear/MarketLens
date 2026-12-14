"""Priority worker pool shared by the broker sidecars.

Broker SDK calls block (MT5 `copy_rates_*` while the terminal downloads, FXCM
`get_history` round trips), so a sidecar runs them off the asyncio loop on
these workers. Queued work runs by priority: a tick or control call never waits
behind a queue of history reads, while a call already running is never
preempted.

The worker count is the broker's to choose. MetaTrader5 is single-threaded per
terminal, so the MT5 sidecar uses one worker. ForexConnect serves concurrent
price-history requests (16 cold 15m reads: 1 worker 9.8 s, 4 workers 5.5 s,
6 workers 5.6 s on the FXCM demo), so the FXCM sidecar uses several, each with
its own price history communicator.

Python 3.7-safe: the FXCM sidecar runs on 3.7 (ForexConnect has no newer wheel).
"""

import asyncio
import itertools
import queue
import threading
from concurrent.futures import Future
from typing import Any, Callable, List

PRIORITY_TICK = 0
PRIORITY_CONTROL = 5
PRIORITY_HISTORY = 10
_STOP_PRIORITY = 2 ** 31 - 1


class PriorityWorkerPool:
    """`workers` threads taking the lowest priority first (FIFO within one)."""

    def __init__(self, workers: int = 1, name: str = "feed-worker") -> None:
        self.workers = max(1, int(workers))
        self._queue = queue.PriorityQueue()  # type: queue.PriorityQueue
        self._sequence = itertools.count()
        self._lock = threading.Lock()
        self._shutdown = False
        self._threads = [
            threading.Thread(target=self._run, name="%s-%d" % (name, index), daemon=True)
            for index in range(self.workers)
        ]  # type: List[threading.Thread]
        for thread in self._threads:
            thread.start()

    def submit(self, priority: int, func: Callable[..., Any], *args: Any) -> Future:
        with self._lock:
            if self._shutdown:
                raise RuntimeError("worker pool is shut down")
            future = Future()  # type: Future
            self._queue.put((priority, next(self._sequence), future, func, args))
            return future

    async def run(self, priority: int, func: Callable[..., Any], *args: Any) -> Any:
        """Await a blocking call on the pool from the event loop."""
        return await asyncio.wrap_future(self.submit(priority, func, *args))

    def _run(self) -> None:
        while True:
            _, _, future, func, args = self._queue.get()
            try:
                if future is None or func is None:
                    return
                if not future.set_running_or_notify_cancel():
                    continue
                try:
                    future.set_result(func(*args))
                except BaseException as exc:  # noqa: BLE001 - hand worker failures to the caller.
                    future.set_exception(exc)
            finally:
                self._queue.task_done()

    def shutdown(self, wait: bool = True, cancel_futures: bool = False) -> None:
        with self._lock:
            if self._shutdown:
                return
            self._shutdown = True
            if cancel_futures:
                while True:
                    try:
                        _, _, future, _, _ = self._queue.get_nowait()
                    except queue.Empty:
                        break
                    if future is not None:
                        future.cancel()
                    self._queue.task_done()
            # One stop marker per worker, after every queued call.
            for _ in self._threads:
                self._queue.put((_STOP_PRIORITY, next(self._sequence), None, None, ()))
        if wait:
            current = threading.current_thread()
            for thread in self._threads:
                if thread is not current:
                    thread.join()
