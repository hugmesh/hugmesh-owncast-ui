/**
 * A steady beat that also runs while the tab is in the background, where the
 * browser stops animation frames and slows timers down: a streamer looks at
 * other windows while on air. A worker's timer is not slowed.
 */
export interface Ticker {
  /** Call `task` once, at the next beat. Returns how to forget it. */
  next(task: () => void): () => void;
  stop(): void;
}

export function startTicker(everyMs: number, beat: () => void): Ticker {
  const waiting = new Set<() => void>();
  const source = `setInterval(() => postMessage(0), ${Math.max(5, everyMs)})`;
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  const worker = new Worker(url);
  worker.onmessage = () => {
    const now = [...waiting];
    waiting.clear();
    now.forEach(task => task());
    beat();
  };
  return {
    next: task => {
      waiting.add(task);
      return () => waiting.delete(task);
    },
    stop: () => {
      worker.terminate();
      URL.revokeObjectURL(url);
      waiting.clear();
    },
  };
}
