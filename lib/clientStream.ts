// Reads a newline-delimited JSON progress stream from one of the /api routes.
export type Progress = { done: number; total: number; label?: string; item?: string };

export async function runStream(
  url: string,
  handlers: {
    onLog?: (msg: string) => void;
    onProgress?: (p: Progress) => void;
    onDone?: (result: unknown) => void;
    onError?: (msg: string) => void;
  },
): Promise<void> {
  const res = await fetch(url, { method: "POST" });
  if (!res.ok && !res.body) {
    const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    handlers.onError?.(data.error ?? `HTTP ${res.status}`);
    return;
  }
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let idx: number;
    while ((idx = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line) as {
          log?: string;
          progress?: Progress;
          done?: boolean;
          result?: unknown;
          error?: string;
        };
        if (msg.error) handlers.onError?.(msg.error);
        else if (msg.progress) handlers.onProgress?.(msg.progress);
        else if (msg.done) handlers.onDone?.(msg.result);
        else if (msg.log) handlers.onLog?.(msg.log);
      } catch {
        /* ignore partial/garbage lines */
      }
    }
  }
}
