// Streams newline-delimited JSON progress from a long-running task so the UI can
// show live progress. Each line is one JSON object: {log}, {progress}, {done,result},
// or {error}. The task receives a `log` function for text and a `progress` function
// for a determinate bar (done/total).
export function streamProgress(
  run: (
    log: (msg: string) => void,
    progress: (done: number, total: number, label?: string, item?: string) => void,
  ) => Promise<unknown>,
): Response {
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (obj: unknown) => controller.enqueue(enc.encode(JSON.stringify(obj) + "\n"));
      try {
        const result = await run(
          (msg) => emit({ log: msg }),
          (done, total, label, item) => emit({ progress: { done, total, label, item } }),
        );
        emit({ done: true, result });
      } catch (e) {
        emit({ error: (e as Error).message });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
    },
  });
}
