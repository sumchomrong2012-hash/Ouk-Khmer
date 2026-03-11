/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { motion, AnimatePresence, LayoutGroup } from 'motion/react';
import { Upload, RotateCcw, ShieldAlert, Users, MessageSquare, Settings, Send, X, Copy, Check, Bot, User, History, Square, Flag, Handshake } from 'lucide-react';
import { Piece, PieceType, Side, Position, Grid } from './types';
import { DEFAULT_PIECES, INITIAL_LAYOUT_WOODIE, INITIAL_LAYOUT_BLACK } from './constants';
import { GoogleGenAI, Type } from "@google/genai";

interface ChatMessage {
  sender: string;
  text: string;
  timestamp: number;
}

export default function App() {
  // --- State ---
  const [gameId, setGameId] = useState(0);
  const [grid, setGrid] = useState<Grid>(() => {
    const newGrid: Grid = Array(8).fill(null).map(() => Array(8).fill(null));
    for (let i = 0; i < 8; i++) {
      newGrid[0][i] = { id: `w-init-${i}`, type: INITIAL_LAYOUT_WOODIE[i], side: 'woodie', hasMoved: false };
      newGrid[2][i] = { id: `w-trey-${i}`, type: 'TREY', side: 'woodie', hasMoved: false };
      newGrid[7][i] = { id: `b-init-${i}`, type: INITIAL_LAYOUT_BLACK[i], side: 'light-black', hasMoved: false };
      newGrid[5][i] = { id: `b-trey-${i}`, type: 'TREY', side: 'light-black', hasMoved: false };
    }
    return newGrid;
  });

  const [turn, setTurn] = useState<Side>('woodie');

  const [selected, setSelected] = useState<Position | null>(null);
  const [validMoves, setValidMoves] = useState<Position[]>([]);
  const [pieceImages, setPieceImages] = useState<Record<PieceType, string>>(() => {
    try {
      const saved = localStorage.getItem('oukPieces');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed === 'object' && parsed !== null) {
          return { ...DEFAULT_PIECES, ...parsed };
        }
      }
    } catch (e) {
      console.error("Failed to load pieces", e);
    }
    return DEFAULT_PIECES;
  });

  // --- Online State ---
  const [roomId, setRoomId] = useState<string>('');
  const [joinedRoom, setJoinedRoom] = useState<string | null>(null);
  const [mySide, setMySide] = useState<Side | 'spectator'>('woodie');
  const [playerName, setPlayerName] = useState(localStorage.getItem('oukPlayerName') || '');
  const [playerNames, setPlayerNames] = useState<{ woodie: string, 'light-black': string }>({
    woodie: 'GUEST',
    'light-black': 'GUEST'
  });
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [playerCount, setPlayerCount] = useState(0);
  const socketRef = useRef<WebSocket | null>(null);

  // --- Settings State ---
  const [neonIntensity, setNeonIntensity] = useState(() => Number(localStorage.getItem('oukNeonIntensity')) || 100);
  const [showMoveHints, setShowMoveHints] = useState(() => localStorage.getItem('oukMoveHints') !== 'false');
  const [enableCountingRule, setEnableCountingRule] = useState(() => localStorage.getItem('oukCountingRule') !== 'false');
  const [soundEnabled, setSoundEnabled] = useState(() => localStorage.getItem('oukSoundEnabled') !== 'false');
  const [profilePic, setProfilePic] = useState(() => localStorage.getItem('oukProfilePic') || '');

  // --- AI State ---
  const [gameMode, setGameMode] = useState<'human' | 'ai'>('human');
  const [aiSide, setAiSide] = useState<Side>('light-black');
  const [aiDifficulty, setAiDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [isThinking, setIsThinking] = useState(false);

  // --- Counting Logic State ---
  const [countingActive, setCountingActive] = useState<{ side: Side, current: number, limit: number } | null>(null);

  const [gameOver, setGameOver] = useState<{ winner: Side | 'draw', reason: string } | null>(null);
  const [lastMove, setLastMove] = useState<{ from: Position, to: Position } | null>(null);
  const [capturedPieces, setCapturedPieces] = useState<{ woodie: { type: PieceType, id: string }[], 'light-black': { type: PieceType, id: string }[] }>({
    woodie: [],
    'light-black': []
  });

  const stateRef = useRef({ grid, turn, countingActive, playerName, playerNames, mySide, gameMode, aiSide, aiDifficulty });

  useEffect(() => {
    stateRef.current = { grid, turn, countingActive, playerName, playerNames, mySide, gameMode, aiSide, aiDifficulty };
  }, [grid, turn, countingActive, playerName, playerNames, mySide, gameMode, aiSide, aiDifficulty]);

  // --- UI State ---
  const [isLoaded, setIsLoaded] = useState(false);
  const [loadingProgress, setLoadingProgress] = useState(0);
  const [showSettings, setShowSettings] = useState(false);
  const [showStopMenu, setShowStopMenu] = useState(false);
  const [showOnlineMenu, setShowOnlineMenu] = useState(false);
  const [drawRequestedBy, setDrawRequestedBy] = useState<Side | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [captureEffect, setCaptureEffect] = useState<Position | null>(null);
  const [isResetting, setIsResetting] = useState(false);

  // --- Sound Service ---
  const audioCtx = useRef<AudioContext | null>(null);
  const playGameOver = useCallback((isWin: boolean) => {
    if (!soundEnabled) return;
    if (!audioCtx.current) {
      audioCtx.current = new (window.AudioContext || (window as any).webkitAudioContext)();
    }
    const ctx = audioCtx.current;
    if (ctx.state === 'suspended') ctx.resume();

    const freqs = isWin ? [523.25, 659.25, 783.99, 1046.50] : [392.00, 349.23, 329.63, 261.63];
    freqs.forEach((freq, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(freq, ctx.currentTime + i * 0.15);
      g.gain.setValueAtTime(0.2, ctx.currentTime + i * 0.15);
      g.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + i * 0.15 + 0.5);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.15);
      o.stop(ctx.currentTime + i * 0.15 + 0.5);
    });
  }, [soundEnabled]);

  const playSound = useCallback((type: 'select' | 'move' | 'capture' | 'check', delay = 0) => {
    if (!soundEnabled) return;
    if (!audioCtx.current) {
      audioCtx.current = new (window.AudioContext || (window as any).webkitAudioContext)();
    }
    const ctx = audioCtx.current;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.connect(gain);
    gain.connect(ctx.destination);

    const now = ctx.currentTime + delay;

    switch (type) {
      case 'select':
        osc.type = 'sine';
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.exponentialRampToValueAtTime(880, now + 0.05);
        gain.gain.setValueAtTime(0.1, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.05);
        osc.start(now);
        osc.stop(now + 0.05);
        break;
      case 'move':
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(110, now + 0.1);
        gain.gain.setValueAtTime(0.1, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.1);
        osc.start(now);
        osc.stop(now + 0.1);
        break;
      case 'capture':
        osc.type = 'square';
        osc.frequency.setValueAtTime(150, now);
        osc.frequency.exponentialRampToValueAtTime(50, now + 0.2);
        gain.gain.setValueAtTime(0.1, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.2);
        osc.start(now);
        osc.stop(now + 0.2);
        break;
      case 'check':
        // Double Drum sound
        [0, 0.15].forEach((offset, i) => {
          const drumOsc = ctx.createOscillator();
          const drumGain = ctx.createGain();
          drumOsc.connect(drumGain);
          drumGain.connect(ctx.destination);
          
          const hitTime = now + offset;
          drumOsc.type = 'sine';
          drumOsc.frequency.setValueAtTime(120 - (i * 20), hitTime);
          drumOsc.frequency.exponentialRampToValueAtTime(40, hitTime + 0.15);
          drumGain.gain.setValueAtTime(0.4, hitTime);
          drumGain.gain.exponentialRampToValueAtTime(0.01, hitTime + 0.2);
          drumOsc.start(hitTime);
          drumOsc.stop(hitTime + 0.2);
        });
        break;
    }
  }, [soundEnabled]);
  const [isShaking, setIsShaking] = useState(false);
  const [showChat, setShowChat] = useState(false);
  const [copied, setCopied] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadTarget, setUploadTarget] = useState<PieceType | 'PROFILE' | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // --- AI Logic ---
  useEffect(() => {
    const interval = setInterval(() => {
      setLoadingProgress(prev => {
        if (prev >= 100) {
          clearInterval(interval);
          setTimeout(() => setIsLoaded(true), 800);
          return 100;
        }
        return prev + Math.random() * 15;
      });
    }, 100);
    return () => clearInterval(interval);
  }, []);

  const getAIMove = async () => {
    if (isThinking) return;
    setIsThinking(true);

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
      
      // Prepare board state for Gemini
      const boardStr = grid.map((row, r) => 
        row.map((p, c) => p ? `${p.side === 'woodie' ? 'W' : 'B'}-${p.type}` : 'EMPTY').join(' | ')
      ).join('\n');

      const difficultyInstructions = {
        easy: "You are a beginner player. Make occasional mistakes and don't always choose the optimal move. Play casually.",
        medium: "You are an intermediate player. Play strategically but don't be overly aggressive. Balance offense and defense.",
        hard: "You are a grandmaster player. Play perfectly, anticipate opponent moves, and be highly aggressive. Choose the absolute best move."
      };

      const prompt = `You are an expert Ouk Khmer (Cambodian Chess) player. 
Difficulty Level: ${aiDifficulty.toUpperCase()}
Instruction: ${difficultyInstructions[aiDifficulty]}

Current board state (8x8 grid, rows 0-7, cols 0-7):
${boardStr}

You are playing as ${aiSide === 'woodie' ? 'WOODIE (W)' : 'DARKWOOD (B)'}. 
It is your turn.

Ouk Khmer Rules Summary:
- KING (ANG): Moves 1 square in any direction.
- QUEEN (NEANG): Moves 1 square diagonally.
- BISHOP (KHON): Moves 1 square diagonally or 1 square forward.
- KNIGHT (SES): Moves in an 'L' shape (2 squares in one direction, then 1 square perpendicular).
- ROOK (TUK): Moves any number of squares horizontally or vertically.
- FISH/PAWN (TREY): Moves 1 square forward. Captures 1 square diagonally forward. Promotes to NEANG at row 5 (for Woodie) or row 2 (for Darkwood).

Analyze the board and choose the BEST legal move. 
Return the move in JSON format: { "from": { "r": number, "c": number }, "to": { "r": number, "c": number } }`;

      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: [{ parts: [{ text: prompt }] }],
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              from: {
                type: Type.OBJECT,
                properties: {
                  r: { type: Type.INTEGER },
                  c: { type: Type.INTEGER }
                },
                required: ["r", "c"]
              },
              to: {
                type: Type.OBJECT,
                properties: {
                  r: { type: Type.INTEGER },
                  c: { type: Type.INTEGER }
                },
                required: ["r", "c"]
              }
            },
            required: ["from", "to"]
          }
        }
      });

      const moveData = JSON.parse(response.text || '{}');
      if (moveData.from && moveData.to) {
        // Validate move
        const legalMoves = getLegalMoves(moveData.from.r, moveData.from.c, grid);
        const isLegal = legalMoves.some(m => m.r === moveData.to.r && m.c === moveData.to.c);
        
        if (isLegal) {
          executeMove(moveData.from, moveData.to);
        } else {
          console.warn("AI suggested illegal move:", moveData);
          // Fallback: pick a random legal move
          makeRandomMove();
        }
      }
    } catch (error) {
      console.error("AI Error:", error);
      makeRandomMove();
    } finally {
      setIsThinking(false);
    }
  };

  const makeRandomMove = () => {
    const allLegalMoves: { from: Position, to: Position }[] = [];
    grid.forEach((row, r) => {
      row.forEach((p, c) => {
        if (p && p.side === turn) {
          const moves = getLegalMoves(r, c, grid);
          moves.forEach(m => allLegalMoves.push({ from: { r, c }, to: m }));
        }
      });
    });

    if (allLegalMoves.length > 0) {
      const randomMove = allLegalMoves[Math.floor(Math.random() * allLegalMoves.length)];
      executeMove(randomMove.from, randomMove.to);
    }
  };

  useEffect(() => {
    if (gameMode === 'ai' && turn === aiSide && !joinedRoom) {
      const timer = setTimeout(() => {
        getAIMove();
      }, 1000);
      return () => clearTimeout(timer);
    }
  }, [turn, gameMode, aiSide, joinedRoom]);

  const kingPositions = useMemo(() => {
    const positions: Record<Side, Position | null> = { woodie: null, 'light-black': null };
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = grid[r][c];
        if (p?.type === 'SDACH') {
          positions[p.side] = { r, c };
        }
      }
    }
    return positions;
  }, [grid]);

  // --- Effects ---
  useEffect(() => {
    try {
      if (Object.keys(pieceImages).length > 0) {
        localStorage.setItem('oukPieces', JSON.stringify(pieceImages));
      }
      localStorage.setItem('oukNeonIntensity', neonIntensity.toString());
      localStorage.setItem('oukMoveHints', showMoveHints.toString());
      localStorage.setItem('oukCountingRule', enableCountingRule.toString());
      localStorage.setItem('oukSoundEnabled', soundEnabled.toString());
      if (profilePic) localStorage.setItem('oukProfilePic', profilePic);
    } catch (e) {
      console.error("Failed to save state", e);
    }
  }, [pieceImages, neonIntensity, showMoveHints, enableCountingRule, profilePic, soundEnabled]);

  useEffect(() => {
    if (chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages]);

  // --- WebSocket Logic ---
  const connectSocket = useCallback((id: string) => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${protocol}//${window.location.host}`);
    socketRef.current = socket;

    socket.onopen = () => {
      socket.send(JSON.stringify({ type: 'join', roomId: id, name: stateRef.current.playerName || 'GUEST' }));
      setJoinedRoom(id);
      if (stateRef.current.playerName) localStorage.setItem('oukPlayerName', stateRef.current.playerName);
    };

    socket.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.type === 'move') {
        setGrid(message.grid);
        setTurn(message.turn);
        setCountingActive(message.countingActive);
        if (message.capturedPieces) setCapturedPieces(message.capturedPieces);
        setGameOver(null);
        playSound('move', 0.75);
        
        if (isCheck(message.turn, message.grid)) {
          setTimeout(() => {
            playSound('check');
            setIsShaking(true);
            setTimeout(() => setIsShaking(false), 600);
          }, 750);
        }
      } else if (message.type === 'chat') {
        setChatMessages(prev => [...prev, message.chat]);
      } else if (message.type === 'name_update') {
        setPlayerNames(prev => ({ ...prev, [message.side]: message.name }));
      } else if (message.type === 'player_joined') {
        setPlayerCount(message.count);
        let side: Side | 'spectator' = 'spectator';
        if (message.count === 1) side = 'woodie';
        else if (message.count === 2) side = 'light-black';
        
        const { mySide: currentMySide, playerName: currentPlayerName, playerNames: currentPlayerNames } = stateRef.current;

        if (currentMySide === 'woodie' || currentMySide === 'light-black') {
          // We were already here, tell the newcomer our name
          socket.send(JSON.stringify({ type: 'name_update', side: currentMySide, name: currentPlayerName || 'GUEST' }));
        } else {
          setMySide(side);
        }
        
        // Sync state to new player
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ 
            type: 'sync_state', 
            grid: stateRef.current.grid, 
            turn: stateRef.current.turn, 
            countingActive: stateRef.current.countingActive,
            playerNames: { ...currentPlayerNames, [side]: message.name || 'GUEST' }
          }));
        }
      } else if (message.type === 'sync_state') {
        if (Array.isArray(message.grid) && message.grid.length === 8) {
          setGrid(message.grid);
        }
        setTurn(message.turn);
        setCountingActive(message.countingActive);
        setGameOver(null);
        if (message.playerNames) setPlayerNames(message.playerNames);
      } else if (message.type === 'DRAW_REQUEST') {
        setDrawRequestedBy(message.side);
      } else if (message.type === 'DRAW_RESPONSE') {
        if (message.accepted) {
          setGameOver({ winner: 'draw', reason: 'DRAW BY AGREEMENT' });
        }
        setDrawRequestedBy(null);
      } else if (message.type === 'SURRENDER') {
        setGameOver({ winner: message.side === 'woodie' ? 'light-black' : 'woodie', reason: 'OPPONENT SURRENDERED' });
      }
    };

    return () => socket.close();
  }, []);

  const sendMove = (newGrid: Grid, nextTurn: Side, nextCounting: any, nextCaptured: any) => {
    if (socketRef.current?.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({
        type: 'move',
        grid: newGrid,
        turn: nextTurn,
        countingActive: nextCounting,
        capturedPieces: nextCaptured
      }));
    }
  };

  const sendChat = () => {
    if (!chatInput.trim()) return;
    const newMessage: ChatMessage = {
      sender: mySide === 'spectator' ? 'Spectator' : getSideName(mySide),
      text: chatInput,
      timestamp: Date.now()
    };
    if (socketRef.current?.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({ type: 'chat', chat: newMessage }));
    }
    setChatMessages(prev => [...prev, newMessage]);
    setChatInput('');
  };

  // --- Game Logic ---
  const getMoves = useCallback((r: number, c: number, currentGrid: Grid): Position[] => {
    const m: Position[] = [];
    const p = currentGrid[r][c];
    if (!p) return m;

    const isWoodie = p.side === 'woodie';
    const forward = isWoodie ? 1 : -1;

    const add = (nr: number, nc: number) => {
      if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && currentGrid[nr][nc]?.side !== p.side) {
        m.push({ r: nr, c: nc });
      }
    };

    switch (p.type) {
      case 'SDACH':
        [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(d => add(r + d[0], c + d[1]));
        break;
      case 'NEANG':
        [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(d => add(r + d[0], c + d[1]));
        // Special first move: jump forward to row 3 (2 squares) if no captures yet
        const noCaptures = capturedPieces.woodie.length === 0 && capturedPieces['light-black'].length === 0;
        if (!p.hasMoved && noCaptures) {
          const jumpR = r + (forward * 2);
          if (jumpR >= 0 && jumpR < 8 && !currentGrid[jumpR][c]) {
            m.push({ r: jumpR, c });
          }
        }
        break;
      case 'KOL':
        [[1, 1], [1, -1], [-1, 1], [-1, -1], [forward, 0]].forEach(d => add(r + d[0], c + d[1]));
        break;
      case 'CES':
        [[2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]].forEach(d => add(r + d[0], c + d[1]));
        break;
      case 'TOK':
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(d => {
          for (let i = 1; i < 8; i++) {
            const nr = r + (d[0] * i), nc = c + (d[1] * i);
            if (nr < 0 || nr > 7 || nc < 0 || nc > 7) break;
            if (!currentGrid[nr][nc]) m.push({ r: nr, c: nc });
            else {
              if (currentGrid[nr][nc]?.side !== p.side) m.push({ r: nr, c: nc });
              break;
            }
          }
        });
        break;
      case 'TREY':
        if (r + forward >= 0 && r + forward < 8 && !currentGrid[r + forward][c]) m.push({ r: r + forward, c: c });
        [[forward, 1], [forward, -1]].forEach(d => {
          const nr = r + d[0], nc = c + d[1];
          if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && currentGrid[nr][nc] && currentGrid[nr][nc]?.side !== p.side) {
            m.push({ r: nr, c: nc });
          }
        });
        break;
    }
    return m;
  }, [capturedPieces]);

  const isCheck = useCallback((side: Side, currentGrid: Grid): boolean => {
    let king: Position | null = null;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if (currentGrid[r][c]?.type === 'SDACH' && currentGrid[r][c]?.side === side) {
          king = { r, c };
        }
      }
    }
    if (!king) return false;
    const enemy = side === 'woodie' ? 'light-black' : 'woodie';
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if (currentGrid[r][c]?.side === enemy) {
          if (getMoves(r, c, currentGrid).some(m => m.r === king!.r && m.c === king!.c)) return true;
        }
      }
    }
    return false;
  }, [getMoves]);

  const getLegalMoves = useCallback((r: number, c: number, currentGrid: Grid): Position[] => {
    const p = currentGrid[r][c];
    if (!p) return [];

    const pseudoMoves = getMoves(r, c, currentGrid);
    const currentlyInCheck = isCheck(p.side, currentGrid);

    return pseudoMoves.filter(m => {
      const nextGrid = currentGrid.map(row => [...row]);
      nextGrid[m.r][m.c] = nextGrid[r][c];
      nextGrid[r][c] = null;
      return !isCheck(p.side, nextGrid);
    });
  }, [getMoves, isCheck]);

  const hasAnyLegalMoves = useCallback((side: Side, currentGrid: Grid): boolean => {
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = currentGrid[r][c];
        if (p && p.side === side) {
          const moves = getLegalMoves(r, c, currentGrid);
          if (moves.length > 0) return true;
        }
      }
    }
    return false;
  }, [getLegalMoves]);

  // --- Counting Logic ---
  const calculateCountingLimit = (opponentSide: Side, currentGrid: Grid) => {
    let hasTok = 0, hasKol = 0, hasCes = 0, hasTrey = 0;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = currentGrid[r][c];
        if (p && p.side === opponentSide) {
          if (p.type === 'TOK') hasTok++;
          if (p.type === 'KOL') hasKol++;
          if (p.type === 'CES') hasCes++;
          if (p.type === 'TREY') hasTrey++;
        }
      }
    }
    
    // If there are unpromoted pawns (TREY), the limit is always 64
    if (hasTrey > 0) return 64;

    if (hasTok >= 2) return 8;
    if (hasTok === 1) return 16;
    if (hasKol >= 2) return 22;
    if (hasKol === 1) return 44;
    if (hasCes >= 2) return 32;
    if (hasCes === 1) return 64;
    return 64;
  };

  const checkAloneKing = (currentGrid: Grid) => {
    let woodiePieces = 0, blackPieces = 0;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = currentGrid[r][c];
        if (p) {
          if (p.side === 'woodie') woodiePieces++;
          else blackPieces++;
        }
      }
    }
    if (woodiePieces === 1 && !countingActive) {
      return { side: 'woodie' as Side, current: woodiePieces + blackPieces, limit: calculateCountingLimit('light-black', currentGrid) };
    }
    if (blackPieces === 1 && !countingActive) {
      return { side: 'light-black' as Side, current: woodiePieces + blackPieces, limit: calculateCountingLimit('woodie', currentGrid) };
    }
    return null;
  };

  const handleSurrender = () => {
    if (socketRef.current && joinedRoom) {
      socketRef.current.send(JSON.stringify({ type: 'SURRENDER', side: mySide }));
    }
    setGameOver({ winner: mySide === 'woodie' ? 'light-black' : 'woodie', reason: 'YOU SURRENDERED' });
    setShowStopMenu(false);
  };

  const handleRequestDraw = () => {
    if (socketRef.current && joinedRoom) {
      socketRef.current.send(JSON.stringify({ type: 'DRAW_REQUEST', side: mySide }));
    }
    setShowStopMenu(false);
  };

  const handleDrawResponse = (accepted: boolean) => {
    if (socketRef.current && joinedRoom) {
      socketRef.current.send(JSON.stringify({ type: 'DRAW_RESPONSE', accepted, side: mySide }));
    }
    if (accepted) {
      setGameOver({ winner: 'draw', reason: 'DRAW BY AGREEMENT' });
    }
    setDrawRequestedBy(null);
  };

  const executeMove = (from: Position, to: Position) => {
    const newGrid = grid.map(row => [...row]);
    const piece = { ...newGrid[from.r][from.c]!, hasMoved: true };
    
    // Promotion logic: TREY promotes to NEANG on the opponent's TREY line
    if (piece.type === 'TREY' && ((piece.side === 'woodie' && to.r === 5) || (piece.side === 'light-black' && to.r === 2))) {
      piece.type = 'NEANG';
    }

    const targetPiece = newGrid[to.r][to.c];
    let nextCaptured = { ...capturedPieces };
    if (targetPiece) {
      nextCaptured = {
        ...capturedPieces,
        [piece.side]: [...capturedPieces[piece.side], { type: targetPiece.type, id: targetPiece.id }]
      };
      setCapturedPieces(nextCaptured);
    }

    newGrid[to.r][to.c] = piece;
    newGrid[from.r][from.c] = null;
    
    setGrid(newGrid);
    setLastMove({ from, to });

    const nextTurn = turn === 'woodie' ? 'light-black' : 'woodie';
    
    // Update Counting Logic
    let nextCounting = countingActive;
    if (enableCountingRule) {
      const woodiePieces = newGrid.flat().filter(p => p?.side === 'woodie').length;
      const blackPieces = newGrid.flat().filter(p => p?.side === 'light-black').length;
      
      if (woodiePieces === 1 && blackPieces === 1) {
        setGameOver({ winner: 'draw', reason: 'BOTH KINGS ALONE' });
        return;
      }

      const aloneData = checkAloneKing(newGrid);
      if (aloneData) {
        nextCounting = aloneData;
      } else if (countingActive) {
        // Stop counting if the side being counted is no longer alone (e.g. promotion)
        const currentSidePieces = countingActive.side === 'woodie' ? woodiePieces : blackPieces;
        if (currentSidePieces > 1) {
          nextCounting = null;
        } else {
          // Re-calculate limit in case pieces were captured or promoted
          const opponentSide = countingActive.side === 'woodie' ? 'light-black' : 'woodie';
          const newLimit = calculateCountingLimit(opponentSide, newGrid);
          nextCounting = { ...countingActive, current: countingActive.current + 1, limit: newLimit };
        }
      }
    } else {
      nextCounting = null;
    }

    if (nextCounting && nextCounting.current >= nextCounting.limit) {
      setGameOver({ winner: 'draw', reason: 'COUNTING LIMIT REACHED' });
      return;
    }

    setTurn(nextTurn);
    setCountingActive(nextCounting);
    setSelected(null);
    setValidMoves([]);
    
    const inCheck = isCheck(nextTurn, newGrid);
    if (inCheck) {
      playSound('check', 0.75);
      setTimeout(() => {
        setIsShaking(true);
        setTimeout(() => setIsShaking(false), 600);
      }, 750);
    } else if (targetPiece) {
      playSound('capture', 0.1);
      setCaptureEffect(to);
      setTimeout(() => setCaptureEffect(null), 800);
    } else {
      playSound('move', 0.75);
    }

    sendMove(newGrid, nextTurn, nextCounting, nextCaptured);

    // Check for Game Over
    if (!hasAnyLegalMoves(nextTurn, newGrid)) {
      if (inCheck) {
        setGameOver({ winner: turn, reason: 'CHECKMATE' });
        playGameOver(turn === mySide);
      } else {
        setGameOver({ winner: 'draw', reason: 'STALEMATE' });
        playGameOver(false);
      }
    }
  };

  const handleAiMove = async () => {
    if (gameOver || turn !== aiSide || isThinking) return;

    const allLegalMoves: { from: Position, to: Position, piece: Piece }[] = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = grid[r][c];
        if (p && p.side === aiSide) {
          const moves = getLegalMoves(r, c, grid);
          moves.forEach(to => allLegalMoves.push({ from: { r, c }, to, piece: p }));
        }
      }
    }

    if (allLegalMoves.length === 0) return;

    if (aiDifficulty === 'easy') {
      const randomMove = allLegalMoves[Math.floor(Math.random() * allLegalMoves.length)];
      executeMove(randomMove.from, randomMove.to);
      return;
    }

    setIsThinking(true);
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const boardStr = grid.map((row, r) => 
        row.map((p, c) => p ? `${p.side[0]}${p.type[0]}${p.type[1]}` : '...').join(' ')
      ).reverse().join('\n');

      const prompt = `You are an expert Ouk Chatchess (Cambodian Chess/Makruk) player. 
Current board (Woodie starts at bottom row 0, indices 0-7):
${boardStr}

It is ${aiSide}'s turn.
Legal moves for ${aiSide}:
${allLegalMoves.map((m, i) => `${i}: ${m.piece.type} at (${m.from.r},${m.from.c}) to (${m.to.r},${m.to.c})`).join('\n')}

Difficulty level: ${aiDifficulty}.
Analyze the board and choose the best move from the list above.
Return ONLY the index of the move in JSON format: {"moveIndex": number}`;

      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              moveIndex: { type: Type.INTEGER }
            },
            required: ["moveIndex"]
          }
        }
      });

      const result = JSON.parse(response.text);
      const move = allLegalMoves[result.moveIndex];
      if (move) {
        executeMove(move.from, move.to);
      } else {
        const randomMove = allLegalMoves[Math.floor(Math.random() * allLegalMoves.length)];
        executeMove(randomMove.from, randomMove.to);
      }
    } catch (error) {
      console.error("AI Error:", error);
      const randomMove = allLegalMoves[Math.floor(Math.random() * allLegalMoves.length)];
      executeMove(randomMove.from, randomMove.to);
    } finally {
      setIsThinking(false);
    }
  };

  useEffect(() => {
    if (gameMode === 'ai' && turn === aiSide && !gameOver && !isThinking) {
      const timer = setTimeout(() => {
        handleAiMove();
      }, 1500);
      return () => clearTimeout(timer);
    }
  }, [turn, gameMode, aiSide, gameOver, isThinking]);

  const handleSquareClick = (r: number, c: number) => {
    if (joinedRoom && mySide !== turn) return;

    const p = grid[r][c];
    if (p && p.side === turn) {
      setSelected({ r, c });
      setValidMoves(getLegalMoves(r, c, grid));
      playSound('select');
    } else if (selected) {
      const move = validMoves.find(m => m.r === r && m.c === c);
      if (move) {
        executeMove(selected, { r, c });
      } else {
        setSelected(null);
        setValidMoves([]);
      }
    }
  };

  const handleReset = () => {
    const confirmReset = gameOver ? true : window.confirm("Start a new game? This will reset the current board and pieces.");
    if (confirmReset) {
      const newGrid: Grid = Array(8).fill(null).map(() => Array(8).fill(null));
      for (let i = 0; i < 8; i++) {
        newGrid[0][i] = { id: `w-init-${i}`, type: INITIAL_LAYOUT_WOODIE[i], side: 'woodie', hasMoved: false };
        newGrid[2][i] = { id: `w-trey-${i}`, type: 'TREY', side: 'woodie', hasMoved: false };
        newGrid[7][i] = { id: `b-init-${i}`, type: INITIAL_LAYOUT_BLACK[i], side: 'light-black', hasMoved: false };
        newGrid[5][i] = { id: `b-trey-${i}`, type: 'TREY', side: 'light-black', hasMoved: false };
      }
      setGrid(newGrid);
      setTurn('woodie');
      setCountingActive(null);
      setSelected(null);
      setValidMoves([]);
      setGameOver(null);
      setLastMove(null);
      setIsThinking(false);
      setGameId(prev => prev + 1);
      setCapturedPieces({ woodie: [], 'light-black': [] });
      
      localStorage.removeItem('oukGrid');
      localStorage.removeItem('oukTurn');

      if (socketRef.current?.readyState === WebSocket.OPEN) {
        socketRef.current.send(JSON.stringify({
          type: 'move',
          grid: newGrid,
          turn: 'woodie',
          countingActive: null
        }));
      }
    }
  };

  const hardReset = () => {
    localStorage.clear();
    window.location.reload();
  };

  const startNewGame = () => {
    const newGrid: Grid = Array(8).fill(null).map(() => Array(8).fill(null));
    for (let i = 0; i < 8; i++) {
      newGrid[0][i] = { id: `w-init-${i}-${Date.now()}`, type: INITIAL_LAYOUT_WOODIE[i], side: 'woodie', hasMoved: false };
      newGrid[2][i] = { id: `w-trey-${i}-${Date.now()}`, type: 'TREY', side: 'woodie', hasMoved: false };
      newGrid[7][i] = { id: `b-init-${i}-${Date.now()}`, type: INITIAL_LAYOUT_BLACK[i], side: 'light-black', hasMoved: false };
      newGrid[5][i] = { id: `b-trey-${i}-${Date.now()}`, type: 'TREY', side: 'light-black', hasMoved: false };
    }
    setGrid(newGrid);
    setTurn('woodie');
    setGameOver(null);
    setLastMove(null);
    setCapturedPieces({ woodie: [], 'light-black': [] });
    setCountingActive(null);
    setGameId(prev => prev + 1);
    setIsResetting(false);
    
    if (joinedRoom && socketRef.current?.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({ 
        type: 'sync_state', 
        grid: newGrid, 
        turn: 'woodie', 
        countingActive: null,
        playerNames: playerNames
      }));
    }
  };

  const triggerUpload = (type: PieceType | 'PROFILE') => {
    setUploadTarget(type);
    fileInputRef.current?.click();
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const result = ev.target?.result as string;
        if (uploadTarget === 'PROFILE') {
          setProfilePic(result);
        } else if (uploadTarget) {
          setPieceImages(prev => ({
            ...prev,
            [uploadTarget]: result
          }));
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const copyRoomId = () => {
    if (joinedRoom) {
      navigator.clipboard.writeText(joinedRoom);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const getSideName = (side: string) => {
    if (gameMode === 'ai' && side === aiSide) return 'GEMINI AI';
    if (side === 'woodie') return playerNames.woodie.toUpperCase();
    if (side === 'light-black') return playerNames['light-black'].toUpperCase();
    return side.toUpperCase();
  };

  const inCheck = isCheck(turn, grid);

  return (
    <LayoutGroup>
      <div className={`min-h-screen bg-[#0a0807] text-white font-sans flex flex-col items-center overflow-hidden p-4 relative ${isShaking ? 'animate-shake' : ''}`}>
        {/* Background Texture Overlay */}
        <div className="fixed inset-0 pointer-events-none opacity-[0.03] mix-blend-overlay bg-[url('https://www.transparenttextures.com/patterns/wood-pattern.png')]" />
        
        <AnimatePresence mode="wait">
        {!isLoaded ? (
          <motion.div 
            key="loader"
            initial={{ opacity: 1 }}
            exit={{ opacity: 0, scale: 1.1 }}
            transition={{ duration: 0.8, ease: "easeInOut" }}
            className="fixed inset-0 z-[200] bg-[#0a0807] flex flex-col items-center justify-center p-8"
          >
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="text-center space-y-8 w-full max-w-md"
            >
              <div className="space-y-2">
                <h1 className="text-5xl font-black tracking-tighter italic text-[#00f2ff] drop-shadow-[0_0_15px_#00f2ff]">
                  OUK KHMER
                </h1>
                <p className="text-[10px] tracking-[0.3em] font-bold opacity-40 uppercase">
                  Cambodian Cyber Chess
                </p>
              </div>

              <div className="space-y-4">
                <div className="h-1 w-full bg-[#1a1410] rounded-full overflow-hidden border border-[#3d2b1f]">
                  <motion.div 
                    className="h-full bg-[#00f2ff] shadow-[0_0_10px_#00f2ff]"
                    initial={{ width: 0 }}
                    animate={{ width: `${loadingProgress}%` }}
                  />
                </div>
                <div className="flex justify-between items-center text-[10px] font-mono font-bold text-[#00f2ff] opacity-60">
                  <span>INITIALIZING NEON CORE</span>
                  <span>{Math.round(loadingProgress)}%</span>
                </div>
              </div>

              <div className="pt-12 grid grid-cols-4 gap-4 opacity-20">
                {['SDACH', 'NEANG', 'KOL', 'CES'].map(t => (
                  <div key={t} className="w-full aspect-square bg-contain bg-no-repeat bg-center grayscale" style={{ backgroundImage: `url(${pieceImages[t as PieceType]})` }} />
                ))}
              </div>
            </motion.div>
          </motion.div>
        ) : (
          <motion.div 
            key="game"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.2 }}
            className="w-full flex flex-col items-center"
          >
      {/* Main Game Area */}
      <div className="flex flex-col lg:flex-row gap-6 items-start justify-center w-full max-w-7xl px-4">
        
        {/* Left Sidebar: Room Info & Chart */}
        <div className="flex flex-col gap-4 w-full lg:w-56 shrink-0">
          {/* Room Info - Hidden by request */}
          {joinedRoom && (
            <div className="bg-[#1a1410] p-3 rounded-xl border border-[#3d2b1f] flex flex-col gap-1.5 w-full">
              <div className="flex justify-between items-center text-[9px] opacity-60 uppercase tracking-tighter">
                <span>Room</span>
                <span>{playerCount}P</span>
              </div>
              <div className="flex items-center justify-between bg-[#0a0807] p-1.5 rounded border border-[#3d2b1f]">
                <span className="font-mono text-[#00f2ff] text-[10px] truncate mr-1">{joinedRoom}</span>
                <button onClick={copyRoomId} className="hover:text-[#00f2ff]">
                  {copied ? <Check size={12} /> : <Copy size={12} />}
                </button>
              </div>
              <div className="text-[9px] text-center">
                <span className="text-[#00f2ff] font-bold uppercase">{getSideName(mySide)}</span>
              </div>
            </div>
          )}

          {/* Piece Chart */}
        </div>

        {/* Board Container */}
        <div className="flex flex-col items-center gap-4 w-full max-w-[min(95vw,600px)] relative">
          
          {/* Top Menu (Over Board) */}
          <div className="absolute top-4 left-4 right-4 flex justify-between items-center z-[100] pointer-events-none">
            <div className="flex items-center gap-2 pointer-events-auto">
              {profilePic && (
                <div className="w-8 h-8 rounded-full border border-[#3d2b1f] overflow-hidden shadow-lg">
                  <img src={profilePic} alt="Profile" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                </div>
              )}
              {isThinking && (
                <motion.div 
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="bg-black/60 backdrop-blur-md border border-[#00f2ff]/30 px-3 py-1 rounded-full text-[#00f2ff] text-[10px] font-black tracking-widest animate-pulse shadow-xl"
                >
                  AI THINKING...
                </motion.div>
              )}
              {countingActive && (
                <motion.div 
                  initial={{ scale: 0.8, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  className="bg-yellow-500/80 backdrop-blur-md border border-yellow-500/50 px-3 py-1 rounded-full text-[10px] font-bold text-black shadow-xl flex items-center gap-1"
                >
                  <History size={12} />
                  {countingActive.current}/{countingActive.limit}
                </motion.div>
              )}
            </div>
            
            <div className="flex gap-1.5 pointer-events-auto">
              <div className="flex bg-black/60 backdrop-blur-md border border-[#3d2b1f] rounded-lg p-1 shadow-xl">
                <button 
                  onClick={() => setGameMode('human')}
                  className={`p-1.5 rounded-md transition-all ${gameMode === 'human' ? 'bg-[#00f2ff] text-black' : 'text-gray-500 hover:text-white'}`}
                >
                  <User size={16} />
                </button>
                <button 
                  onClick={() => {
                    setGameMode(gameMode === 'human' ? 'ai' : 'human');
                    if (gameMode === 'human') setMySide(aiSide === 'woodie' ? 'light-black' : 'woodie');
                  }}
                  className={`p-1.5 rounded-md transition-all ${gameMode === 'ai' ? 'bg-[#00f2ff] text-black' : 'text-gray-500 hover:text-white'}`}
                >
                  <Bot size={16} />
                </button>
              </div>

              <button 
                onClick={() => setShowStopMenu(true)}
                className="p-1.5 bg-black/60 backdrop-blur-md border border-red-500/30 rounded-lg text-red-500 hover:bg-red-500/20 transition-all shadow-xl"
              >
                <Square size={16} fill="currentColor" />
              </button>
              <button 
                onClick={() => isResetting ? startNewGame() : (setIsResetting(true), setTimeout(() => setIsResetting(false), 3000))}
                className={`p-1.5 bg-black/60 backdrop-blur-md border rounded-lg transition-all shadow-xl ${isResetting ? 'bg-red-600 text-white border-red-600 animate-pulse' : 'border-orange-500/30 text-orange-500'}`}
              >
                <RotateCcw size={16} />
              </button>
              <button 
                onClick={() => { setShowOnlineMenu(!showOnlineMenu); setShowChat(false); setShowSettings(false); }} 
                className={`p-1.5 bg-black/60 backdrop-blur-md border rounded-lg transition-all shadow-xl ${showOnlineMenu ? 'border-[#00f2ff] text-[#00f2ff]' : 'border-[#3d2b1f] hover:border-[#00f2ff]'}`}
              >
                <Users size={16} />
              </button>
              <button 
                onClick={() => { setShowChat(!showChat); setShowOnlineMenu(false); setShowSettings(false); }} 
                className={`p-1.5 bg-black/60 backdrop-blur-md border rounded-lg transition-all shadow-xl relative ${showChat ? 'border-[#00f2ff] text-[#00f2ff]' : 'border-[#3d2b1f] hover:border-[#00f2ff]'}`}
              >
                <MessageSquare size={16} />
                {chatMessages.length > 0 && !showChat && <span className="absolute -top-0.5 -right-0.5 w-2 h-2 bg-[#00f2ff] rounded-full animate-ping" />}
              </button>
              <button 
                onClick={() => { setShowSettings(!showSettings); setShowChat(false); setShowOnlineMenu(false); }} 
                className={`p-1.5 bg-black/60 backdrop-blur-md border rounded-lg transition-all shadow-xl ${showSettings ? 'border-[#00f2ff] text-[#00f2ff]' : 'border-[#3d2b1f] hover:border-[#00f2ff]'}`}
              >
                <Settings size={16} />
              </button>
            </div>
          </div>
          
          {/* Captured Pieces (Top Side) */}
          <div className="w-full flex justify-center gap-1 mb-2 h-8 overflow-x-auto scrollbar-hide">
            {capturedPieces[mySide === 'woodie' ? 'light-black' : 'woodie'].map((p, i) => (
              <motion.div 
                key={p.id}
                initial={{ scale: 0, opacity: 0 }}
                animate={{ scale: 1, opacity: 0.6 }}
                className="w-6 h-6 bg-contain bg-no-repeat bg-center grayscale brightness-200"
                style={{ backgroundImage: `url(${pieceImages[p.type]})` }}
              />
            ))}
          </div>

          <div className="perspective-[1000px] w-full flex justify-center relative" key={gameId}>
            {/* Digital Counting Overlay */}
            {countingActive && (
              <div className="absolute inset-0 z-40 pointer-events-none flex items-center justify-center overflow-hidden">
                <motion.div 
                  initial={{ opacity: 0, scale: 2 }}
                  animate={{ opacity: 0.25, scale: 1 }}
                  className="font-mono text-[15vw] text-red-600 select-none blur-[1px] drop-shadow-[0_0_40px_#ff0000] font-black"
                  style={{ fontFamily: '"Courier New", Courier, monospace' }}
                >
                  {countingActive.current.toString().padStart(2, '0')}/{countingActive.limit}
                </motion.div>
              </div>
            )}
            <motion.div 
              key={gameId}
              animate={{ 
                x: isShaking ? [0, -8, 8, -8, 8, 0] : 0,
                y: isShaking ? [0, 4, -4, 4, -4, 0] : 0,
                rotate: isShaking ? [0, -0.5, 0.5, -0.5, 0.5, 0] : 0,
                boxShadow: turn === 'woodie' || turn === 'light-black' 
                  ? [
                      '0 40px 80px rgba(0,0,0,0.9), 0 0 20px rgba(0,242,255,0.1)',
                      '0 40px 80px rgba(0,0,0,0.9), 0 0 50px rgba(0,242,255,0.4)',
                      '0 40px 80px rgba(0,0,0,0.9), 0 0 20px rgba(0,242,255,0.1)'
                    ] 
                  : '0 40px 80px rgba(0,0,0,0.9)'
              }}
              transition={{ 
                x: { duration: 0.5, ease: "linear" },
                y: { duration: 0.5, ease: "linear" },
                rotate: { duration: 0.5, ease: "linear" },
                boxShadow: { repeat: Infinity, duration: 2, ease: "easeInOut" }
              }}
              className={`p-2 sm:p-4 bg-[#3d2b1f] border-[6px] sm:border-[12px] border-[#2a1d15] shadow-[0_20px_50px_rgba(0,0,0,0.8),inset_0_0_40px_rgba(0,0,0,0.5),0_15px_0_#1a1410] rounded-xl rotate-x-[25deg] w-full aspect-square transition-all duration-500 ${
                isThinking 
                  ? 'ring-8 ring-[#00f2ff]/30 shadow-[0_0_40px_rgba(0,242,255,0.3),0_15px_0_#1a1410]' 
                  : turn === 'woodie' 
                    ? 'ring-4 ring-[#00f2ff]/40 shadow-[0_0_30px_rgba(0,242,255,0.2),0_15px_0_#1a1410]' 
                    : 'ring-4 ring-white/10'
              }`}
            >
              <div className="absolute inset-0 pointer-events-none opacity-20 mix-blend-overlay bg-[url('https://www.transparenttextures.com/patterns/wood-pattern.png')]" />
              <div className={`grid grid-cols-8 grid-rows-8 w-full h-full relative z-10 ${mySide === 'light-black' ? 'rotate-180' : ''}`}>
                {isThinking && (
                  <motion.div 
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="absolute inset-0 z-50 bg-black/10 backdrop-blur-[1px] flex items-center justify-center pointer-events-none"
                  >
                    <motion.div 
                      animate={{ scale: [1, 1.1, 1], opacity: [0.3, 0.6, 0.3] }}
                      transition={{ repeat: Infinity, duration: 2 }}
                      className="w-32 h-32 border-4 border-[#00f2ff]/30 rounded-full flex items-center justify-center"
                    >
                      <Bot size={48} className="text-[#00f2ff]/40" />
                    </motion.div>
                  </motion.div>
                )}
                <LayoutGroup>
                  {Array.from({ length: 8 }).map((_, rIdx) => {
                  const r = 7 - rIdx;
                  return Array.from({ length: 8 }).map((_, c) => {
                    const p = grid[r][c];
                    const isSelected = selected?.r === r && selected?.c === c;
                      const isValidMove = showMoveHints && validMoves.some(m => m.r === r && m.c === c);
                      const isLastMoveFrom = lastMove?.from.r === r && lastMove?.from.c === c;
                      const isLastMoveTo = lastMove?.to.r === r && lastMove?.to.c === c;
                      const isKingInCheck = p?.type === 'SDACH' && isCheck(p.side, grid);
                      
                      const glowOpacity = neonIntensity / 100;
                      const isCapture = isValidMove && p;

                      return (
                        <div
                          key={`${r}-${c}`}
                          onClick={() => handleSquareClick(r, c)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={() => handleSquareClick(r, c)}
                          className={`
                            relative flex items-center justify-center cursor-pointer transition-all duration-200 border border-black/10
                            ${(r + c) % 2 === 0 ? 'bg-[#eecfa1]' : 'bg-[#8b5a2b]'}
                            ${isSelected ? 'z-30' : ''}
                            ${isValidMove ? 'z-20 bg-[#00f2ff]/20' : ''}
                            ${isLastMoveFrom ? 'bg-yellow-600/40' : ''}
                            ${isLastMoveTo ? 'bg-yellow-600/50' : ''}
                          `}
                          style={{
                            boxShadow: isSelected 
                              ? `0 0 ${25 * glowOpacity}px #00f2ff, inset 0 0 ${15 * glowOpacity}px #00f2ff`
                              : isValidMove 
                                ? (isCapture ? `inset 0 0 ${20 * glowOpacity}px #ef4444` : `inset 0 0 ${15 * glowOpacity}px #00f2ff`)
                                : isKingInCheck 
                                  ? `inset 0 0 ${25 * glowOpacity}px #ef4444, 0 0 ${10 * glowOpacity}px #ef4444` 
                                  : isLastMoveTo
                                    ? `0 0 ${15 * glowOpacity}px rgba(234, 179, 8, 0.4), inset 0 0 ${10 * glowOpacity}px rgba(234, 179, 8, 0.3)`
                                    : 'none',
                            border: isSelected 
                              ? `2px solid rgba(0, 242, 255, ${0.5 + 0.5 * glowOpacity})` 
                              : isValidMove 
                                ? (isCapture ? `2px solid rgba(239, 68, 68, ${0.3 + 0.4 * glowOpacity})` : `2px solid rgba(0, 242, 255, ${0.2 + 0.3 * glowOpacity})`)
                                : isLastMoveTo
                                  ? `2px solid rgba(234, 179, 8, ${0.4 * glowOpacity})`
                                  : isLastMoveFrom
                                    ? `1px dashed rgba(234, 179, 8, ${0.3 * glowOpacity})`
                                    : 'none'
                          }}
                        >
                          {isLastMoveFrom && (
                            <motion.div
                              initial={{ opacity: 0 }}
                              animate={{ opacity: [0.1, 0.3, 0.1] }}
                              transition={{ repeat: Infinity, duration: 1.5 }}
                              className="absolute inset-0 bg-yellow-300 pointer-events-none z-10"
                            />
                          )}
                          {isLastMoveTo && (
                            <motion.div
                              initial={{ opacity: 0 }}
                              animate={{ opacity: [0.2, 0.5, 0.2] }}
                              transition={{ repeat: Infinity, duration: 1.5 }}
                              className="absolute inset-0 bg-yellow-300 pointer-events-none z-10"
                            />
                          )}
                          {isSelected && (
                            <motion.div
                              animate={{ scale: [1, 1.05, 1], opacity: [0.3, 0.6, 0.3] }}
                              transition={{ repeat: Infinity, duration: 2 }}
                              className="absolute inset-0 border-2 border-[#00f2ff] rounded-sm pointer-events-none z-30"
                            />
                          )}
                          {isValidMove && (
                            <motion.div
                              initial={{ scale: 0, opacity: 0 }}
                              animate={{ scale: 1, opacity: 1 }}
                              className="absolute inset-0 flex items-center justify-center pointer-events-none z-40"
                            >
                               {p ? (
                                <motion.div 
                                  animate={{ 
                                    scale: [1, 1.1, 1],
                                    opacity: [0.8, 1, 0.8]
                                  }}
                                  transition={{ repeat: Infinity, duration: 1 }}
                                  className="w-[92%] h-[92%] border-[3px] border-red-500 rounded-full shadow-[0_0_20px_rgba(239,68,68,0.8)]" 
                                />
                              ) : (
                                <motion.div 
                                  animate={{ 
                                    scale: [1, 1.3, 1],
                                    opacity: [0.7, 1, 0.7]
                                  }}
                                  transition={{ repeat: Infinity, duration: 1.5 }}
                                  className="w-5 h-5 bg-[#00f2ff] rounded-full shadow-[0_0_20px_#00f2ff]" 
                                />
                              )}
                            </motion.div>
                          )}
                          {captureEffect?.r === r && captureEffect?.c === c && (
                          <motion.div
                            initial={{ scale: 0, opacity: 0 }}
                            animate={{ scale: [0, 1.2, 1.5], opacity: [0, 0.8, 0] }}
                            transition={{ duration: 0.5, ease: "easeOut" }}
                            className="absolute inset-0 z-40 pointer-events-none flex items-center justify-center"
                          >
                            <div className="w-16 h-16 bg-white/40 rounded-full blur-xl border-4 border-[#00f2ff]/50" />
                          </motion.div>
                        )}
                        <AnimatePresence mode="popLayout">
                            {p && (
                              <motion.div
                                key={p.id}
                                layout
                                layoutId={p.id}
                                initial={{ opacity: 0, scale: 0.8 }}
                                animate={{ 
                                  opacity: 1,
                                  scale: 1,
                                  zIndex: isSelected || isLastMoveTo ? 50 : 10
                                }}
                                exit={{ 
                                  opacity: 0, 
                                  scale: 1.5,
                                  rotate: 15,
                                  y: -20,
                                  filter: 'brightness(3) blur(8px)',
                                  transition: { duration: 0.4 }
                                }}
                                transition={{
                                  layout: { duration: 0.5, ease: "anticipate" },
                                  opacity: { duration: 0.3 },
                                  scale: { duration: 0.3 }
                                }}
                                draggable={joinedRoom ? mySide === turn : true}
                                onDragStart={() => handleSquareClick(r, c)}
                                className="relative w-full h-full flex items-center justify-center"
                              >
                                <motion.div
                                  animate={{ 
                                    y: isSelected ? -15 : 0,
                                    x: isKingInCheck ? [0, -2, 2, -2, 2, 0] : 0,
                                    scale: isSelected ? 1.1 : 1,
                                    rotate: isSelected 
                                      ? (mySide === 'light-black' ? 185 : 5) 
                                      : (mySide === 'light-black' ? 180 : 0),
                                    scaleX: (p.type === 'CES' && kingPositions[p.side === 'woodie' ? 'light-black' : 'woodie'])
                                      ? (kingPositions[p.side === 'woodie' ? 'light-black' : 'woodie']!.c > c ? 1 : -1) * (mySide === 'light-black' ? -1 : 1)
                                      : 1,
                                    filter: isSelected 
                                      ? `drop-shadow(0 15px 20px rgba(0,0,0,0.6)) drop-shadow(0 0 20px #00f2ff) ${p.side === 'light-black' ? 'grayscale(1) brightness(0.8)' : 'sepia(0.3) brightness(1.2)'}`
                                      : p.side === 'light-black' ? `drop-shadow(0 8px 10px rgba(0,0,0,0.6)) grayscale(1) brightness(0.6) drop-shadow(0 0 ${2 * glowOpacity}px #00f2ff)` : `drop-shadow(0 8px 10px rgba(0,0,0,0.6)) sepia(0.3) brightness(1.05)`,
                                  }}
                                  transition={{ 
                                    duration: 0.3, 
                                    ease: "easeInOut",
                                    filter: { duration: 0.2 },
                                    x: isKingInCheck ? { repeat: Infinity, duration: 0.4 } : { duration: 0.3 }
                                  }}
                                  whileHover={{ 
                                    scale: 1.15, 
                                    filter: `drop-shadow(0 12px 15px rgba(0,0,0,0.5)) drop-shadow(0 0 15px #00f2ff) ${p.side === 'light-black' ? 'grayscale(1) brightness(0.8)' : 'sepia(0.3) brightness(1.1)'}`,
                                    zIndex: 60 
                                  }}
                                  whileTap={{ scale: 0.95 }}
                                  className={`
                                    w-[85%] h-[85%] bg-contain bg-no-repeat bg-center transition-shadow drop-shadow-2xl
                                    ${p.side === 'light-black' ? 'sepia-[0.5] brightness-[0.8]' : 'sepia-[0.2] brightness-[1.1]'}
                                  `}
                                  style={{ 
                                    backgroundImage: `url(${pieceImages[p.type]})`,
                                  }}
                                />
                                {isSelected && (
                                  <motion.div 
                                    initial={{ opacity: 0, scale: 0.5 }}
                                    animate={{ opacity: 0.4, scale: 1.2 }}
                                    className="absolute -bottom-1 w-10 h-2 bg-black rounded-full blur-md"
                                  />
                                )}
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      );
                    });
                  })}
                </LayoutGroup>
              </div>
            </motion.div>
          </div>

          {/* Captured Pieces (Bottom Side) */}
          <div className="w-full flex justify-center gap-1 mt-2 h-8 overflow-x-auto scrollbar-hide">
            {capturedPieces[mySide === 'woodie' ? 'woodie' : 'light-black'].map((p, i) => (
              <motion.div 
                key={p.id}
                initial={{ scale: 0, opacity: 0 }}
                animate={{ scale: 1, opacity: 0.6 }}
                className="w-6 h-6 bg-contain bg-no-repeat bg-center grayscale brightness-200"
                style={{ backgroundImage: `url(${pieceImages[p.type]})` }}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Online Players Modal */}
      <AnimatePresence>
        {showOnlineMenu && (
          <motion.div 
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            className="fixed right-4 top-20 w-80 bg-[#3d2b1f] border border-[#5c3c24] rounded-2xl flex flex-col shadow-[0_0_50px_rgba(0,0,0,0.8)] z-[200] overflow-hidden"
          >
            <div className="p-4 border-b border-[#5c3c24] flex justify-between items-center bg-[#2a1d15]/80 backdrop-blur-sm">
              <h3 className="font-bold flex items-center gap-2 text-[#00f2ff] uppercase tracking-widest text-xs">
                <Users size={16} /> Online Players
              </h3>
              <button onClick={() => setShowOnlineMenu(false)} className="p-1 hover:bg-white/5 rounded-full transition-all">
                <X size={18} className="text-gray-500 hover:text-white" />
              </button>
            </div>
            <div className="p-4 bg-black/20 space-y-4">
              {!joinedRoom ? (
                <div className="space-y-3">
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase tracking-widest opacity-40 font-bold">Your Name</label>
                    <input 
                      type="text" 
                      placeholder="Enter Name" 
                      value={playerName}
                      onChange={(e) => setPlayerName(e.target.value)}
                      className="w-full bg-black/40 border border-[#5c3c24] p-2 rounded-xl focus:border-[#00f2ff] outline-none transition-all text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase tracking-widest opacity-40 font-bold">Room ID</label>
                    <input 
                      type="text" 
                      placeholder="Enter Room ID" 
                      value={roomId}
                      onChange={(e) => setRoomId(e.target.value)}
                      className="w-full bg-black/40 border border-[#5c3c24] p-2 rounded-xl focus:border-[#00f2ff] outline-none transition-all text-sm"
                    />
                  </div>
                  <button 
                    onClick={() => {
                      connectSocket(roomId || Math.random().toString(36).substring(7));
                      setShowOnlineMenu(false);
                    }}
                    className="w-full bg-[#00f2ff] text-black font-black py-3 rounded-xl hover:bg-[#00d2df] transition-all uppercase tracking-widest text-xs shadow-[0_0_15px_rgba(0,242,255,0.3)]"
                  >
                    {roomId ? 'Join Room' : 'Create Room'}
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex justify-between items-center bg-black/40 p-3 rounded-xl border border-[#5c3c24]">
                    <div className="space-y-0.5">
                      <p className="text-[10px] uppercase tracking-widest opacity-40 font-bold">Room ID</p>
                      <p className="font-mono text-[#00f2ff] text-sm">{joinedRoom}</p>
                    </div>
                    <button onClick={copyRoomId} className="p-2 hover:bg-white/5 rounded-lg transition-all text-[#00f2ff]">
                      {copied ? <Check size={16} /> : <Copy size={16} />}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="bg-black/40 p-3 rounded-xl border border-[#5c3c24] text-center">
                      <p className="text-[10px] uppercase tracking-widest opacity-40 font-bold mb-1">Players</p>
                      <p className="text-lg font-black text-white">{playerCount}</p>
                    </div>
                    <div className="bg-black/40 p-3 rounded-xl border border-[#5c3c24] text-center">
                      <p className="text-[10px] uppercase tracking-widest opacity-40 font-bold mb-1">Your Side</p>
                      <p className="text-xs font-black text-[#00f2ff] uppercase">{getSideName(mySide)}</p>
                    </div>
                  </div>
                  <button 
                    onClick={() => {
                      socketRef.current?.close();
                      setJoinedRoom(null);
                    }}
                    className="w-full bg-red-500/10 border border-red-500/30 text-red-500 font-bold py-2 rounded-xl hover:bg-red-500/20 transition-all uppercase tracking-widest text-[10px]"
                  >
                    Leave Room
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Chat Modal */}
      <AnimatePresence>
        {showChat && (
          <motion.div 
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            className="fixed right-4 top-20 bottom-4 w-80 bg-[#3d2b1f] border border-[#5c3c24] rounded-2xl flex flex-col shadow-[0_0_50px_rgba(0,0,0,0.8)] z-[200] overflow-hidden"
          >
            <div className="p-4 border-b border-[#5c3c24] flex justify-between items-center bg-[#2a1d15]/80 backdrop-blur-sm">
              <h3 className="font-bold flex items-center gap-2 text-[#00f2ff] uppercase tracking-widest text-xs">
                <MessageSquare size={16} /> Chat
              </h3>
              <button onClick={() => setShowChat(false)} className="p-1 hover:bg-white/5 rounded-full transition-all">
                <X size={18} className="text-gray-500 hover:text-white" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-4 scrollbar-hide bg-black/20">
              {chatMessages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center opacity-20 text-center space-y-2">
                  <MessageSquare size={32} />
                  <p className="text-[10px] uppercase tracking-widest">No messages yet</p>
                </div>
              ) : (
                chatMessages.map((msg, i) => (
                  <motion.div 
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    key={i} 
                    className={`flex flex-col ${msg.sender === (mySide === 'spectator' ? 'Spectator' : getSideName(mySide)) ? 'items-end' : 'items-start'}`}
                  >
                    <div className="flex items-center gap-1.5 mb-1 opacity-40">
                      <span className="text-[9px] font-bold uppercase tracking-tighter">{msg.sender}</span>
                      <span className="text-[8px]">{new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                    </div>
                    <div className={`px-3 py-2 rounded-2xl text-[13px] leading-relaxed max-w-[90%] ${
                      msg.sender === (mySide === 'spectator' ? 'Spectator' : getSideName(mySide)) 
                        ? 'bg-[#00f2ff] text-black rounded-tr-none font-medium shadow-[0_0_15px_rgba(0,242,255,0.2)]' 
                        : 'bg-[#2a1d15] text-gray-200 rounded-tl-none border border-white/5'
                    }`}>
                      {msg.text}
                    </div>
                  </motion.div>
                ))
              )}
              <div ref={chatEndRef} />
            </div>
            <div className="p-4 border-t border-[#5c3c24] flex gap-2 bg-[#2a1d15]">
              <input 
                type="text" 
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyPress={(e) => e.key === 'Enter' && sendChat()}
                placeholder="Type a message..."
                className="flex-1 bg-black/40 border border-[#5c3c24] px-3 py-2 rounded-xl text-sm outline-none focus:border-[#00f2ff] transition-all placeholder:opacity-20"
              />
              <button onClick={sendChat} className="p-2 bg-[#00f2ff] text-black rounded-xl hover:bg-[#00d2df] transition-all shadow-[0_0_10px_rgba(0,242,255,0.3)]">
                <Send size={18} />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Settings Modal (Now Dropdown) */}
      <AnimatePresence>
        {showSettings && (
          <motion.div 
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            className="fixed right-4 top-20 bottom-4 w-96 bg-[#1a1410] border border-[#3d2b1f] rounded-2xl flex flex-col shadow-[0_0_50px_rgba(0,0,0,0.8)] z-[200] overflow-hidden"
          >
            <div className="p-4 border-b border-[#3d2b1f] flex justify-between items-center bg-[#2a1d15]/80 backdrop-blur-sm">
              <h3 className="font-bold flex items-center gap-2 text-[#00f2ff] uppercase tracking-widest text-xs">
                <Settings size={16} /> Settings
              </h3>
              <button onClick={() => setShowSettings(false)} className="p-1 hover:bg-white/5 rounded-full transition-all">
                <X size={18} className="text-gray-500 hover:text-white" />
              </button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-6 space-y-8 scrollbar-hide bg-black/20">
              {/* Account Section */}
              <section>
                <h3 className="text-[10px] font-bold tracking-widest text-[#00f2ff] mb-4 uppercase opacity-60">Profile</h3>
                <div className="flex items-center gap-4 bg-[#1a1410]/40 p-4 rounded-xl border border-[#3d2b1f]">
                  <div className="relative group cursor-pointer shrink-0" onClick={() => triggerUpload('PROFILE')}>
                    <div className="w-12 h-12 rounded-full border border-[#3d2b1f] overflow-hidden bg-[#0a0807] flex items-center justify-center group-hover:border-[#00f2ff] transition-all">
                      {profilePic ? (
                        <img src={profilePic} alt="Profile" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                      ) : (
                        <User size={24} className="text-gray-600" />
                      )}
                    </div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <input 
                      type="text" 
                      value={playerName}
                      onChange={(e) => setPlayerName(e.target.value)}
                      placeholder="Display Name"
                      className="w-full bg-transparent border-b border-[#3d2b1f] py-1 focus:border-[#00f2ff] outline-none transition-all text-sm font-bold"
                    />
                  </div>
                </div>
              </section>

              {/* Sound & Visuals */}
              <section className="grid grid-cols-2 gap-4">
                <div className="bg-[#3d2b1f]/40 p-4 rounded-xl border border-[#5c3c24] space-y-2">
                  <label className="text-[10px] font-bold opacity-40 uppercase tracking-widest">Sound</label>
                  <button 
                    onClick={() => setSoundEnabled(!soundEnabled)}
                    className={`w-full py-2 rounded-lg text-[10px] font-bold uppercase transition-all border ${soundEnabled ? 'bg-[#00f2ff]/10 text-[#00f2ff] border-[#00f2ff]/30' : 'bg-black/40 text-gray-500 border-[#3d2b1f]'}`}
                  >
                    {soundEnabled ? 'ENABLED' : 'DISABLED'}
                  </button>
                </div>
                <div className="bg-[#3d2b1f]/40 p-4 rounded-xl border border-[#5c3c24] space-y-2">
                  <label className="text-[10px] font-bold opacity-40 uppercase tracking-widest">Hints</label>
                  <button 
                    onClick={() => setShowMoveHints(!showMoveHints)}
                    className={`w-full py-2 rounded-lg text-[10px] font-bold uppercase transition-all border ${showMoveHints ? 'bg-[#00f2ff]/10 text-[#00f2ff] border-[#00f2ff]/30' : 'bg-black/40 text-gray-500 border-[#3d2b1f]'}`}
                  >
                    {showMoveHints ? 'SHOW' : 'HIDE'}
                  </button>
                </div>
              </section>

              {/* AI Section */}
              <section className="space-y-4">
                <h3 className="text-[10px] font-bold tracking-widest text-[#00f2ff] uppercase opacity-60">AI Opponent</h3>
                <div className="bg-[#3d2b1f]/40 p-4 rounded-xl border border-[#5c3c24] space-y-4">
                  <div className="space-y-2">
                    <label className="text-[9px] font-bold opacity-40 uppercase tracking-widest">Difficulty</label>
                    <div className="grid grid-cols-3 gap-1">
                      {(['easy', 'medium', 'hard'] as const).map(level => (
                        <button
                          key={level}
                          onClick={() => setAiDifficulty(level)}
                          className={`py-1.5 rounded-lg text-[9px] font-bold uppercase transition-all border ${aiDifficulty === level ? 'bg-[#00f2ff] text-black border-[#00f2ff]' : 'bg-black/40 text-white border-[#3d2b1f]'}`}
                        >
                          {level}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </section>

              {/* Custom Pieces */}
              <section className="space-y-4">
                <h3 className="text-[10px] font-bold tracking-widest text-[#00f2ff] uppercase opacity-60">Custom Pieces</h3>
                <div className="grid grid-cols-3 gap-2">
                  {(['SDACH', 'NEANG', 'KOL', 'CES', 'TOK', 'TREY'] as PieceType[]).map(type => (
                    <div 
                      key={type}
                      onClick={() => triggerUpload(type)}
                      className="aspect-square bg-black/40 border border-[#3d2b1f] rounded-xl flex items-center justify-center cursor-pointer hover:border-[#00f2ff] group relative overflow-hidden"
                    >
                      <img src={pieceImages[type]} alt={type} className="w-[60%] h-[60%] object-contain group-hover:scale-110 transition-all" referrerPolicy="no-referrer" />
                      <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-all">
                        <Upload size={14} className="text-[#00f2ff]" />
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </div>

            <div className="p-4 border-t border-[#3d2b1f] bg-[#2a1d15] space-y-2">
              <button 
                onClick={() => {
                  localStorage.setItem('oukPieces', JSON.stringify(pieceImages));
                  localStorage.setItem('oukNeonIntensity', neonIntensity.toString());
                  localStorage.setItem('oukMoveHints', showMoveHints.toString());
                  localStorage.setItem('oukCountingRule', enableCountingRule.toString());
                  localStorage.setItem('oukSoundEnabled', soundEnabled.toString());
                  if (profilePic) localStorage.setItem('oukProfilePic', profilePic);
                  setSaveSuccess(true);
                  setTimeout(() => {
                    setSaveSuccess(false);
                    setShowSettings(false);
                  }, 1000);
                }}
                className={`w-full py-3 rounded-xl font-black uppercase tracking-widest text-xs transition-all ${saveSuccess ? 'bg-green-500 text-white' : 'bg-[#00f2ff] text-black hover:bg-[#00d2df]'}`}
              >
                {saveSuccess ? 'SAVED!' : 'SAVE SETTINGS'}
              </button>
              <button
                onClick={() => isResetting ? hardReset() : (setIsResetting(true), setTimeout(() => setIsResetting(false), 3000))}
                className={`w-full py-2 rounded-xl font-bold uppercase tracking-widest text-[9px] transition-all border ${isResetting ? 'bg-red-600 text-white border-red-600 animate-pulse' : 'bg-red-900/10 text-red-500 border-red-500/20'}`}
              >
                {isResetting ? 'CONFIRM RESET?' : 'RESET ALL DATA'}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <input
        type="file"
        ref={fileInputRef}
        className="hidden"
        accept="image/*"
        onChange={handleFileUpload}
      />

      {/* STOP Menu */}
      <AnimatePresence>
        {showStopMenu && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[400] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          >
            <motion.div 
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
              className="bg-[#3d2b1f] border-2 border-[#5c3c24] rounded-3xl p-8 max-w-sm w-full text-center shadow-[0_0_50px_rgba(0,0,0,1)]"
            >
              <h2 className="text-2xl font-bold mb-6 uppercase tracking-tighter flex items-center justify-center gap-2">
                <Square size={20} className="text-red-500" fill="currentColor" /> STOP GAME?
              </h2>
              <div className="space-y-3">
                <button 
                  onClick={handleRequestDraw}
                  className="w-full bg-white/5 border border-white/10 text-white font-bold py-4 rounded-xl hover:bg-white/10 transition-all flex items-center justify-center gap-2 uppercase tracking-widest"
                >
                  <Handshake size={18} /> Offer Draw
                </button>
                <button 
                  onClick={handleSurrender}
                  className="w-full bg-red-500/10 border border-red-500/30 text-red-500 font-bold py-4 rounded-xl hover:bg-red-500/20 transition-all flex items-center justify-center gap-2 uppercase tracking-widest"
                >
                  <Flag size={18} /> Surrender
                </button>
                <button 
                  onClick={() => setShowStopMenu(false)}
                  className="w-full text-gray-500 font-bold py-4 rounded-xl hover:text-white transition-all uppercase tracking-widest text-xs"
                >
                  Cancel
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Draw Request Popup */}
      <AnimatePresence>
        {drawRequestedBy && drawRequestedBy !== mySide && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[400] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          >
            <motion.div 
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
              className="bg-[#3d2b1f] border-2 border-[#5c3c24] rounded-3xl p-8 max-w-sm w-full text-center shadow-[0_0_50px_rgba(0,0,0,1)]"
            >
              <Handshake size={40} className="text-[#00f2ff] mx-auto mb-4" />
              <h2 className="text-2xl font-bold mb-2 uppercase tracking-tighter">Draw Offered</h2>
              <p className="text-gray-400 text-sm mb-8">Opponent has offered a draw. Do you accept?</p>
              <div className="grid grid-cols-2 gap-3">
                <button 
                  onClick={() => handleDrawResponse(true)}
                  className="bg-[#00f2ff] text-black font-bold py-4 rounded-xl hover:bg-[#00d2df] transition-all uppercase tracking-widest"
                >
                  Accept
                </button>
                <button 
                  onClick={() => handleDrawResponse(false)}
                  className="bg-white/5 border border-white/10 text-white font-bold py-4 rounded-xl hover:bg-white/10 transition-all uppercase tracking-widest"
                >
                  Decline
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Game Over Modal */}
      <AnimatePresence>
        {gameOver && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[300] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
          >
            <motion.div 
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              className="bg-[#1a1410] border border-[#3d2b1f] p-8 rounded-3xl max-w-sm w-full text-center space-y-6 shadow-[0_0_50px_rgba(0,242,255,0.2)]"
            >
              <div className="space-y-2">
                <h2 className="text-4xl font-black italic text-[#00f2ff] tracking-tighter uppercase">
                  {gameOver.winner === 'draw' ? 'DRAW' : 'VICTORY'}
                </h2>
                <p className="text-xs tracking-[0.3em] font-bold opacity-40 uppercase">
                  {gameOver.reason}
                </p>
              </div>

              <div className="py-4">
                {gameOver.winner !== 'draw' ? (
                  <div className="space-y-2">
                    <p className="text-sm opacity-60">Winner</p>
                    <p className="text-2xl font-bold text-white uppercase tracking-widest">{getSideName(gameOver.winner)}</p>
                  </div>
                ) : (
                  <p className="text-lg text-white opacity-80">The match ended in a draw.</p>
                )}
              </div>

              <div className="flex flex-col gap-3">
                <button 
                  onClick={handleReset}
                  className="w-full bg-[#00f2ff] text-black font-black py-4 rounded-xl hover:bg-[#00d2df] transition-all uppercase tracking-widest text-sm"
                >
                  New Game
                </button>
                <button 
                  onClick={() => setGameOver(null)}
                  className="w-full bg-transparent border border-[#3d2b1f] text-white font-bold py-3 rounded-xl hover:bg-white/5 transition-all uppercase tracking-widest text-xs"
                >
                  Review Board
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )}
</AnimatePresence>
      </div>
    </LayoutGroup>
  );
}
