export interface PieceReport {
  square: string;
  type: 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
  color: 'w' | 'b';
  tactical: number;
  strategic: number;
  protection: number;
  seeCp: number;
  searchLossCp: number;
  attackers: string[];
  defenders: string[];
  staysDefended: boolean | null;
  forced: boolean;
  searched: boolean;
  reasonsTactical: string[];
  reasonsStrategic: string[];
  reasonsProtection: string[];
}

export interface SquareMark {
  favorable: number;
  dangerous: number;
  cede: number;
  best: boolean;
}

export interface Analysis {
  fen: string;
  horizon: number;
  depthReached: number;
  nodes: number;
  timeMs: number;
  evalCp: number;
  pvUci: string[];
  bestUci: string | null;
  mateForcedFor: 'w' | 'b' | null;
  mateInMoves: number | null;
  mateThreatFor: 'w' | 'b' | null;
  mateThreatInMoves: number | null;
  inCheck: boolean;
  partial: boolean;
  /** True when iterative deepening stopped on the clock before the asked horizon. */
  timedOut: boolean;
  pieces: PieceReport[];
  squares: Record<string, SquareMark>;
}

export interface PlayResult {
  uci: string | null;
  evalCp: number;
  depth: number;
  mateInMoves: number | null;
}
