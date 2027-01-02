const {
    QiTwoPlayerRoomBase,
    qiProtocol,
    qiMatchTimeControl,
    qiBoardSeatOverlay
} = require('../common');

const R = (function () {
    const DEFAULT_N = 7;
    const isValidSize = n => Number.isInteger(n) && n >= 7 && n <= 19;
    const copyBoard = board => board.map(row => row.slice());
    const sideFromSlot = slot => slot === 'player1' ? 'white' : 'black';
    const slotFromSide = side => side === 'white' ? 'player1' : 'player2';
    const oppositeSide = side => side === 'white' ? 'black' : 'white';
    const pieceSide = v => v === 2 ? 'white' : v === 1 ? 'black' : null;

    function createInitialBoard(n) {
        const board = Array.from({ length: n }, () => Array(n).fill(0));
        board[0][n - 1] = board[n - 1][0] = 2;
        board[0][0] = board[n - 1][n - 1] = 1;
        return board;
    }

    // 外圈十六格都可以跳到，包括横二纵一等位置，中间是否有子不影响跳跃。
    function movesFrom(board, row, col) {
        const moves = [];
        for (let r = row - 2; r <= row + 2; r++) {
            for (let c = col - 2; c <= col + 2; c++) {
                if (board[r]?.[c] === 0) moves.push({ row: r, col: c });
            }
        }
        return moves;
    }

    function canMove(board, side) {
        for (let r = 0; r < board.length; r++) {
            for (let c = 0; c < board.length; c++) {
                if (pieceSide(board[r][c]) === side && movesFrom(board, r, c).length) return true;
            }
        }
        return false;
    }

    function counts(board) {
        let white = 0, black = 0;
        for (const row of board) for (const v of row) {
            if (v === 2) white++;
            if (v === 1) black++;
        }
        return { white, black };
    }

    function play(board, side, move) {
        const { fromRow, fromCol, toRow, toCol } = move;
        if (![fromRow, fromCol, toRow, toCol].every(Number.isInteger)) return null;
        const piece = board[fromRow]?.[fromCol];
        if (pieceSide(piece) !== side || board[toRow]?.[toCol] !== 0) return null;
        const distance = Math.max(Math.abs(toRow - fromRow), Math.abs(toCol - fromCol));
        if (distance > 2) return null;

        const next = copyBoard(board);
        if (distance === 2) next[fromRow][fromCol] = 0;
        next[toRow][toCol] = piece;
        for (let r = toRow - 1; r <= toRow + 1; r++) {
            for (let c = toCol - 1; c <= toCol + 1; c++) {
                if (next[r]?.[c] === 3 - piece) next[r][c] = piece;
            }
        }
        // 无棋可走时自动让手，不额外写入一手虚着。
        const other = oppositeSide(side);
        const nextSide = canMove(next, other) ? other : side;
        return { board: next, nextSide, ended: nextSide === side && !canMove(next, side) };
    }

    function parseMove(entry) {
        if (typeof entry !== 'string') return entry;
        const match = /^([WB])(\d+),(\d+)>(\d+),(\d+)$/i.exec(entry.trim());
        if (!match) return null;
        return {
            player: match[1].toUpperCase() === 'W' ? 'player1' : 'player2',
            fromRow: +match[2], fromCol: +match[3], toRow: +match[4], toCol: +match[5]
        };
    }

    return { DEFAULT_N, isValidSize, copyBoard, sideFromSlot, slotFromSide, oppositeSide,
        pieceSide, createInitialBoard, movesFrom, counts, play, parseMove };
})();

class AtaxxRoom extends QiTwoPlayerRoomBase {
    constructor(room) {
        super(room);
        this.boardSize = R.DEFAULT_N;
        this.boardRows = this.boardSize;
        this.boardCols = this.boardSize;
        this.resetToEmpty();
    }

    _stopClockTicker() {
        if (this._clockInterval) {
            clearInterval(this._clockInterval);
            this._clockInterval = null;
        }
    }

    _broadcastClock() {
        if (!this.tcClock || !this.tcClock.timed || this.gameOver) return;
        this.broadcast({ type: 'clockUpdate', clock: qiMatchTimeControl.snapshotForClient(this.tcClock) });
    }

    _startClockTicker() {
        this._stopClockTicker();
        if (!this.tcClock || !this.tcClock.timed) return;
        this._clockInterval = setInterval(() => {
            if (!this.tcClock || !this.tcClock.timed || this.gameOver) return;
            const { lostSlot, winnerSlot } = qiMatchTimeControl.drain(this.tcClock, Date.now());
            if (lostSlot) {
                this._stopClockTicker();
                this.gameOver = true;
                this.winner = winnerSlot;
                this.recordResultText = lostSlot === 'player2' ? '黑方超时，白胜' : '白方超时，黑胜';
                this.broadcast({ type: 'broadcast', action: 'timeLoss', player: lostSlot, winner: winnerSlot, ...this.getState() });
                return;
            }
            this._broadcastClock();
        }, 1000);
    }

    /** 只有一人入座（或都没入座）时的默认选时方：先手方 player1（与其它棋种统一） */
    _firstPickerSlot() {
        const tb = this.slotJoinedAt.player1;
        const tw = this.slotJoinedAt.player2;
        if (tb == null || tw == null) return 'player1';
        return tb <= tw ? 'player1' : 'player2';
    }
    afterColorAssigned(ws, slot) {
        this.slotJoinedAt[slot] = Date.now();
        this._maybeBeginTimeNegotiation();
    }
    _timeAllowsPlay(slot) {
        if (this.gameOver || !this.matchStarted || this.tcNego || this.tcSettings === null) return false;
        return slot === R.slotFromSide(this.sideToMove);
    }

    _drainClockBeforeMove(slot) {
        if (!this.tcClock || !this.tcClock.timed || this.gameOver) return true;
        if (slot !== R.slotFromSide(this.sideToMove)) return true;
        const { lostSlot, winnerSlot } = qiMatchTimeControl.drain(this.tcClock, Date.now());
        if (lostSlot) {
            this._stopClockTicker();
            this.gameOver = true;
            this.winner = winnerSlot;
            this.recordResultText = lostSlot === 'player2' ? '黑方超时，白胜' : '白方超时，黑胜';
            this.broadcast({ type: 'broadcast', action: 'timeLoss', player: lostSlot, winner: winnerSlot, ...this.getState() });
            return false;
        }
        return true;
    }

    _syncClockAfterTurnChange() {
        if (!this.tcClock || !this.tcClock.timed || this.gameOver) return;
        qiMatchTimeControl.setActiveSlot(this.tcClock, R.slotFromSide(this.sideToMove), Date.now());
        this._broadcastClock();
    }

    getMoveCount() {
        return this.moveHistory.length;
    }

    /** 聊天/棋谱里显示的执方名：这些棋种白方先行，player1 座执白 */
    getChatSideLabel(slot) {
        return slot === 'player1' ? '白方' : (slot === 'player2' ? '黑方' : String(slot));
    }

    getState() {
        const n = this.boardSize;
        const last = this.lastMove;
        return {
            board: this.board,
            boardSize: n,
            boardRows: n,
            boardCols: n,
            initialBoard: this.openingBoard ? this.openingBoard.map((row) => row.slice()) : null,
            sideToMove: this.sideToMove,
            currentPlayer: this.sideToMove === 'white' ? 1 : 2,
            numberOfHands: this.moveHistory.length + 1,
            lastFrom: last ? { row: last.fromRow, col: last.fromCol } : null,
            lastTo: last ? { row: last.toRow, col: last.toCol } : null,
            lastMove: last ? { ...last } : null,
            gameOver: this.gameOver,
            winner: this.winner,
            moveHistory: this.moveHistory.slice(),
            matchTime: {
                negotiation: this.tcNego,
                settings: this.tcSettings,
                clock: this.tcClock && this.tcClock.timed ? qiMatchTimeControl.snapshotForClient(this.tcClock) : null
            },
            matchStarted: this.matchStarted,
            recordResultText: this.recordResultText,
            slots: {
                player2: !!this.room.getPlayerBySlot('player2'),
                player1: !!this.room.getPlayerBySlot('player1')
            }
        };
    }

    exportRecord() {
        return {
            format: 'muzei',
            version: 2,
            gameType: '同化棋',
            gameId: 'ataxx',
            boardSize: this.boardSize,
            boardRows: this.boardSize,
            boardCols: this.boardSize,
            moves: this.moveHistory.map(m =>
                (m.player === 'player1' ? 'W' : 'B') + m.fromRow + ',' + m.fromCol + '>' + m.toRow + ',' + m.toCol),
            result: this.gameOver ? this.winner : null,
            timeControl: this.tcSettings ? {
                enabled: this.tcSettings.timed === true,
                mainMinutes: this.tcSettings.timed ? this.tcSettings.mainMinutes : 0,
                byoyomiSeconds: this.tcSettings.timed ? this.tcSettings.byoyomiSeconds : 0,
                maxTimeouts: this.tcSettings.timed ? this.tcSettings.maxTimeouts : 0
            } : null,
            resultText: this.recordResultText
        };
    }

    resetToEmpty() {
        this.board = R.createInitialBoard(this.boardSize);
        this.openingBoard = R.copyBoard(this.board);
        this.sideToMove = 'white';
        this.currentPlayer = 1;
        this.historyBoards = [];
        this.lastMove = null;
        this.moveHistory = [];
        this.gameOver = false;
        this.winner = null;
        this.recordResultText = null;
        this.pendingNewGame = null;
        this.pendingUndo = null;
        this.pendingDraw = null;
        this.slotJoinedAt = { player2: null, player1: null };
        this.tcNego = null;
        this.tcSettings = null;
        this.tcClock = null;
        this.matchStarted = false;
        this.hostWs = null;
        this._stopClockTicker();
    }

    _play(slot, move) {
        if (this.gameOver || slot !== R.slotFromSide(this.sideToMove)) return false;
        const result = R.play(this.board, this.sideToMove, move);
        if (!result) return false;
        const { fromRow, fromCol, toRow, toCol } = move;
        this.historyBoards.push(this.board);
        this.lastMove = { type: 'move', player: slot, fromRow, fromCol, toRow, toCol };
        this.moveHistory.push(this.lastMove);
        this.board = result.board;
        this.sideToMove = result.nextSide;
        this.currentPlayer = result.nextSide === 'white' ? 1 : 2;
        this.pendingUndo = null;
        if (result.ended) {
            const { white, black } = R.counts(this.board);
            this.gameOver = true;
            this.winner = white === black ? 'draw' : white > black ? 'player1' : 'player2';
            this.recordResultText = white === black ? '和棋' : (white > black ? '白胜' : '黑胜') + Math.abs(white - black) + '子';
            this._stopClockTicker();
        }
        return true;
    }

    undoStepsFor(slot) {
        return qiProtocol.undoStepsToLastMove(this.moveHistory, slot);
    }

    performUndoSteps(steps = 1) {
        const target = this.moveHistory.length - steps;
        if (target < 0) return;
        const last = this.moveHistory[target];
        this.board = this.historyBoards[target];
        this.historyBoards.length = this.moveHistory.length = target;
        this.sideToMove = R.sideFromSlot(last.player);
        this.currentPlayer = last.player === 'player1' ? 1 : 2;
        this.lastMove = this.moveHistory.at(-1) || null;
        this._syncClockAfterTurnChange();
        this.broadcast({ type: 'broadcast', action: 'undoAccept', ...this.getState() });
    }

    /** 观战者改路数：仅在无棋手、无着法、未开局时允许 */
    setBoardSize(newSize, requesterWs) {
        const n = Number(newSize);
        if (!R.isValidSize(n)) {
            requesterWs.send(JSON.stringify({ type: 'error', message: '棋盘大小无效（需为 7-19 路）。' }));
            return false;
        }
        if (!qiProtocol.canChangeRoomSettings(this)) return false;
        qiProtocol.prepareRoomSettingsChange(this);
        this.boardSize = n;
        this.boardRows = n;
        this.boardCols = n;
        this.resetToEmpty();
        this.broadcast({ type: 'boardSizeChanged', ...this.getState() });
        return true;
    }

    importRecord(data, requesterWs) {
        const reject = message => requesterWs.send(JSON.stringify({ type: 'error', message }));
        if (data?.gameId !== 'ataxx' || !Array.isArray(data.moves)) return reject('需要同化棋棋谱。');
        const n = data.boardSize ?? R.DEFAULT_N;
        if (!R.isValidSize(n)) return reject('棋谱中的棋盘大小无效。');

        // 先在临时局面验证，保证无效棋谱不会改动房间。
        const replay = new AtaxxRoom(this.room);
        replay.boardSize = n;
        replay.resetToEmpty();
        for (const [i, raw] of data.moves.entries()) {
            const move = R.parseMove(raw);
            if (!move || !replay._play(move.player, move)) return reject('棋谱第' + (i + 1) + '手不合法。');
        }
        this.boardSize = this.boardRows = this.boardCols = n;
        this.resetToEmpty();
        for (const key of ['board', 'sideToMove', 'currentPlayer', 'moveHistory', 'historyBoards',
            'lastMove', 'gameOver', 'winner', 'recordResultText']) this[key] = replay[key];
        if (!this.gameOver && ['player1', 'player2', 'draw'].includes(data.result)) {
            this.gameOver = true;
            this.winner = data.result;
            this.recordResultText = data.resultText ? String(data.resultText) : '';
        }
        if (!this.matchStarted && this.moveHistory.length > 0) {
            this.matchStarted = true;
            this.tcSettings = this.tcSettings || { timed: false };
        }
        this.broadcast({
            type: 'importSuccess',
            ...this.getState(),
            replayData: {
                boardSize: n,
                moves: this.moveHistory.slice(),
                initialBoard: this.openingBoard ? this.openingBoard.map((row) => row.slice()) : null,
                resultText: this.recordResultText
            }
        });
    }

    handleMessage(ws, msg) {
        const slot = this.room.getSlotByWs(ws);
        switch (msg.type) {
            case 'selectColor':
                qiProtocol.selectColor(this, ws, msg);
                break;
            case 'timeControlSubmit':
                this._handleTimeControlSubmit(ws, msg);
                break;
            case 'timeControlAccept':
                this._handleTimeControlAccept(ws);
                break;
            case 'exportRecord':
                qiProtocol.exportRecord(this, ws);
                break;
            case 'importRecord':
                qiProtocol.importRecord(this, ws, msg);
                break;
            case 'resetRoom':
                qiProtocol.resetRoomToEmpty(this, ws);
                break;
            case 'setBoardSize':
                qiProtocol.setBoardSizeObserverOnly(this, ws, msg, slot);
                break;
            case 'move': {
                if (this.gameOver) return;
                if (!this._timeAllowsPlay(slot)) return;
                if (!this._drainClockBeforeMove(slot)) return;
                if (!this._play(slot, msg)) return;
                if (!this.gameOver) this._syncClockAfterTurnChange();
                this.broadcast({ type: 'broadcast', action: 'move', ...this.getState() });
                break;
            }
            case 'requestUndo':
                qiProtocol.undoWuziqiHistory(this, ws, msg, slot);
                break;
            case 'undoResponse':
                if (!slot || !this.pendingUndo || this.pendingUndo.requester === ws) return;
                qiProtocol.undoResponseWuziqiHistory(this, ws, msg);
                break;
            case 'resign':
                if (slot && !this.gameOver) {
                    this.recordResultText = slot === 'player2' ? '黑方认输，白胜' : '白方认输，黑胜';
                    this._stopClockTicker();
                }
                qiProtocol.resign(this, ws, slot);
                break;
            case 'requestNewGame':
                qiProtocol.requestNewGame(this, ws, slot);
                break;
            case 'newGameResponse':
                qiProtocol.newGameResponse(this, ws, msg);
                break;
            case 'requestDraw':
                qiProtocol.requestDraw(this, ws, slot);
                break;
            case 'drawResponse':
                qiProtocol.drawResponse(this, ws, msg, {
                    onDrawResolved: () => {
                        this.recordResultText = '双方同意作和';
                        this._stopClockTicker();
                    }
                });
                break;
            default:
                break;
        }
    }

    resetGame() {
        this.resetToEmpty();
        qiProtocol.releaseAllSeats(this);
        this.broadcast({ type: 'newGameStarted', ...this.getState(), slots: { player2: false, player1: false } });
    }

    onPlayerLeave(ws) {
        const slot = this.room.getSlotByWs(ws);
        if (slot) this.room.broadcast({ type: 'playerLeft', slot });
        if (slot) this.slotJoinedAt[slot] = null;
        if (this.tcNego) {
            this.tcNego = null;
            this.room.broadcast({ type: 'timeControlReset', reason: 'playerLeft' });
        }
    }
}

module.exports = {
    initRoom(room) {
        room.gameLogic = new AtaxxRoom(room);
        qiBoardSeatOverlay.install(room.gameLogic);
        room.maxPlayers = 2;
    }
};
