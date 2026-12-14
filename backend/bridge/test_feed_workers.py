import asyncio
import threading
import time
import unittest

from bridge import feed_workers
from bridge.feed_workers import PRIORITY_HISTORY, PRIORITY_TICK, PriorityWorkerPool


class PriorityWorkerPoolTests(unittest.TestCase):
    def test_queued_tick_runs_before_queued_history(self):
        pool = PriorityWorkerPool(1, "test")
        started, release = threading.Event(), threading.Event()
        order = []

        def blocking_history():
            started.set()
            release.wait(timeout=1)
            order.append("blocking-history")

        def record(name):
            order.append(name)
            return name

        first = pool.submit(PRIORITY_HISTORY, blocking_history)
        self.assertTrue(started.wait(timeout=1))
        queued_history = pool.submit(PRIORITY_HISTORY, record, "queued-history")
        queued_tick = pool.submit(PRIORITY_TICK, record, "tick")
        release.set()

        first.result(timeout=1)
        self.assertEqual(queued_tick.result(timeout=1), "tick")
        self.assertEqual(queued_history.result(timeout=1), "queued-history")
        pool.shutdown()
        self.assertEqual(order, ["blocking-history", "tick", "queued-history"])

    def test_workers_run_blocking_calls_in_parallel(self):
        pool = PriorityWorkerPool(4, "test")
        barrier = threading.Barrier(4, timeout=2)
        names = set()

        def meet():
            names.add(threading.current_thread().name)
            barrier.wait()  # only passes when four calls run at once
            return True

        futures = [pool.submit(PRIORITY_HISTORY, meet) for _ in range(4)]
        self.assertTrue(all(future.result(timeout=2) for future in futures))
        self.assertEqual(names, {"test-0", "test-1", "test-2", "test-3"})
        pool.shutdown()

    def test_errors_reach_the_caller_and_the_worker_survives(self):
        pool = PriorityWorkerPool(1, "test")

        def fail():
            raise ValueError("broker said no")

        with self.assertRaises(ValueError):
            pool.submit(PRIORITY_HISTORY, fail).result(timeout=1)
        self.assertEqual(pool.submit(PRIORITY_HISTORY, lambda: 7).result(timeout=1), 7)
        pool.shutdown()

    def test_run_awaits_from_the_event_loop(self):
        pool = PriorityWorkerPool(2, "test")
        loop = asyncio.new_event_loop()
        try:
            result = loop.run_until_complete(pool.run(PRIORITY_HISTORY, lambda a, b: a + b, 2, 3))
        finally:
            loop.close()
        self.assertEqual(result, 5)
        pool.shutdown()

    def test_shutdown_finishes_queued_work_or_cancels_it(self):
        pool = PriorityWorkerPool(1, "test")
        release = threading.Event()
        pool.submit(PRIORITY_HISTORY, release.wait, 1)
        queued = pool.submit(PRIORITY_HISTORY, time.sleep, 0)
        pool.shutdown(wait=False, cancel_futures=True)
        release.set()
        self.assertTrue(queued.cancelled())
        with self.assertRaises(RuntimeError):
            pool.submit(PRIORITY_HISTORY, time.sleep, 0)

        drained = PriorityWorkerPool(2, "test")
        results = [drained.submit(PRIORITY_HISTORY, lambda value=value: value) for value in range(6)]
        drained.shutdown(wait=True)
        self.assertEqual([future.result(timeout=0) for future in results], list(range(6)))

    def test_priorities_are_shared_constants(self):
        self.assertLess(feed_workers.PRIORITY_TICK, feed_workers.PRIORITY_CONTROL)
        self.assertLess(feed_workers.PRIORITY_CONTROL, feed_workers.PRIORITY_HISTORY)


if __name__ == "__main__":
    unittest.main()
