/**
 * `try { await task() } finally { onFinally() }` kept outside React components
 * and hooks: the React Compiler cannot lower a `finally` clause and skips the
 * whole component that contains one. `onFinally` runs after the task settles,
 * also when it returns early or throws, and the task's result or error passes
 * through unchanged.
 */
export async function withFinally<T>(
  task: () => Promise<T>,
  onFinally: () => void,
): Promise<T> {
  try {
    return await task();
  } finally {
    onFinally();
  }
}
