// Blob messages share their underlying bytes. Keep gzip and stream
// consumption in the worker, including for simultaneous chart panes.
self.onmessage = async ({ data: { id, body } }) => {
  try {
    const stream = body.stream().pipeThrough(new CompressionStream("gzip"));
    const compressed = await new Response(stream).blob();
    self.postMessage({ id, compressed });
  } catch {
    self.postMessage({ id, compressed: null });
  }
};
