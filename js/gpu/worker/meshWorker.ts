/// <reference lib="webworker" />
/** Mesh build worker. Protocol: main -> {type:'build', req: BuildRequest}; worker -> {id, res: BuildResult} (typed arrays transferred) or {id, error}. */
import { runRequest, transferList, type BuildRequest } from './buildChunk.js';

const ctx = self as unknown as { postMessage(m: unknown, t?: Transferable[]): void; onmessage: ((e: MessageEvent) => void) | null };
ctx.onmessage = (e: MessageEvent): void => {
  const req = (e.data && e.data.req) as BuildRequest;
  try {
    const res = runRequest(req);
    ctx.postMessage({ id: req.id, res }, transferList(res));
  } catch (err) {
    ctx.postMessage({ id: req.id, error: String((err as Error)?.stack || err) });
  }
};
