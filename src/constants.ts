import { PieceType } from './types';

export const DEFAULT_PIECES: Record<PieceType, string> = {
  TREY: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxMDAgMTAwIj48Y2lyY2xlIGN4PSI1MCIgY3k9IjUwIiByPSI0MCIgZmlsbD0iZ3JheSIvPjwvc3ZnPg==',
  TOK: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxMDAgMTAwIj48cmVjdCB4PSIyMCIgeT0iMjAiIHdpZHRoPSI2MCIgaGVpZ2h0PSI2MCIgZmlsbD0iZ3JheSIvPjwvc3ZnPg==',
  CES: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxMDAgMTAwIj48cGF0aCBkPSJNMjAgODAgTDUwIDIwIEw4MCA4MFoiIGZpbGw9ImdyYXkiLz48L3N2Zz4=',
  KOL: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxMDAgMTAwIj48Y2lyY2xlIGN4PSI1MCIgY3k9IjUwIiByPSIzMCIgZmlsbD0iZ3JheSIvPjwvc3ZnPg==',
  NEANG: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxMDAgMTAwIj48Y2lyY2xlIGN4PSI1MCIgY3k9IjUwIiByPSIyMCIgZmlsbD0iZ3JheSIvPjwvc3ZnPg==',
  SDACH: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxMDAgMTAwIj48cmVjdCB4PSIzMCIgeT0iMTAiIHdpZHRoPSI0MCIgaGVpZ2h0PSI4MCIgZmlsbD0iZ3JheSIvPjwvc3ZnPg=='
};

export const INITIAL_LAYOUT_WOODIE: PieceType[] = ['TOK', 'CES', 'KOL', 'SDACH', 'NEANG', 'KOL', 'CES', 'TOK'];
export const INITIAL_LAYOUT_BLACK: PieceType[] = ['TOK', 'CES', 'KOL', 'NEANG', 'SDACH', 'KOL', 'CES', 'TOK'];
