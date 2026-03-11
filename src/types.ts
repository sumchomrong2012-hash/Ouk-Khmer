export type PieceType = 'TREY' | 'TOK' | 'CES' | 'KOL' | 'NEANG' | 'SDACH';
export type Side = 'woodie' | 'light-black';

export interface Piece {
  id: string;
  type: PieceType;
  side: Side;
  hasMoved?: boolean;
}

export interface Position {
  r: number;
  c: number;
}

export type Grid = (Piece | null)[][];
