import { analyzeFen, chooseMove } from './engine/analyze.ts';
import type { Analysis, PlayResult } from './types.ts';

export type WorkerIn =
  | { id: number; kind: 'analyze'; fen: string; horizon: number }
  | { id: number; kind: 'play'; fen: string; depth: number; timeMs: number };

export type WorkerOut =
  | { id: number; kind: 'partial'; result: Analysis }
  | { id: number; kind: 'analysis'; result: Analysis }
  | { id: number; kind: 'move'; play: PlayResult }
  | { id: number; kind: 'error'; message: string };

const scope = self as unknown as {
  onmessage: ((ev: MessageEvent<WorkerIn>) => void) | null;
  postMessage: (data: WorkerOut) => void;
};

scope.onmessage = (ev) => {
  const msg = ev.data;
  try {
    if (msg.kind === 'analyze') {
      const partial = analyzeFen(msg.fen, msg.horizon, false);
      scope.postMessage({ id: msg.id, kind: 'partial', result: partial });
      const full = analyzeFen(msg.fen, msg.horizon, true);
      scope.postMessage({ id: msg.id, kind: 'analysis', result: full });
    } else {
      const play = chooseMove(msg.fen, msg.depth, msg.timeMs);
      scope.postMessage({ id: msg.id, kind: 'move', play });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    scope.postMessage({ id: msg.id, kind: 'error', message });
  }
};
