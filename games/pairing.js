const {
    QiTwoPlayerRoomBase,
    qiProtocol,
    qiMatchTimeControl,
    qiBoardSeatOverlay
} = require('../common');

const R = (function () {
    const DEFAULT_N = 5;
    const isValidSize = n => Number.isInteger(n) && n >= 5 && n <= 15 && n % 2 === 1;
    const copyBoard = board => board.map(row => row.slice());
    const slotFromSide = side => side === 'white' ? 'player1' : 'player2';
    const oppositeSide = side => side === 'white' ? 'black' : 'white';
    const pieceSide = v => v === 2 ? 'white' : v === 1 ? 'black' : null;
    const directions = [[1, 0], [-1, 0], [0, 1], [0, -1]];

    function createInitialBoard(n) {
        const board = Array.from({ length: n }, () => Array(n).fill(0));
        board[0].fill(2);
        board[n - 1].fill(1);
        for (let r = 1; r < (n >> 1); r++) {
            board[r][0] = board[r][n - 1] = 2;
            board[n - 1 - r][0] = board[n - 1 - r][n - 1] = 1;
        }
        return board;
    }

    function validOpening(board, n) {
        return Array.isArray(board) && board.length === n && board.every(line =>
            Array.isArray(line) && line.length === n && line.every(v => v === 0 || v === 1 || v === 2));
    }

    function movesFrom(board, row, col) {
        const own = board[row]?.[col];
        const targets = [];
        if (!own) return targets;
        for (const [dr, dc] of directions) {
            const r = row + dr, c = col + dc;
            const cell = board[r]?.[c];
            if (cell === 0 || cell === 3 - own) targets.push({ row: r, col: c });
        }
        return targets;
    }

    function canMove(board, side) {
        return board.some((line, r) => line.some((v, c) =>
            pieceSide(v) === side && movesFrom(board, r, c).length > 0));
    }

    // 每枚棋子恰有一个正交相邻的同色伙伴，才会组成彼此独立的对子。
    function allPaired(board, piece) {
        let found = false;
        for (let r = 0; r < board.length; r++) {
            for (let c = 0; c < board.length; c++) {
                if (board[r][c] !== piece) continue;
                found = true;
                let neighbors = 0;
                for (const [dr, dc] of directions) {
                    if (board[r + dr]?.[c + dc] === piece) neighbors++;
                }
                if (neighbors !== 1) return false;
            }
        }
        return found;
    }

    function play(pos, move) {
        if (!move || pos.winner || (move.type != null && move.type !== 'move')) return null;
        const { board, sideToMove } = pos;
        const { fromRow, fromCol, toRow, toCol } = move;
        if (![fromRow, fromCol, toRow, toCol].every(Number.isInteger)) return null;
        const piece = board[fromRow]?.[fromCol];
        if (pieceSide(piece) !== sideToMove ||
            !movesFrom(board, fromRow, fromCol).some(t => t.row === toRow && t.col === toCol)) return null;
        const next = copyBoard(board);
        next[fromRow][fromCol] = 0;
        next[toRow][toCol] = piece;
        const other = oppositeSide(sideToMove);
        const player = slotFromSide(sideToMove);
        const lastMove = { type: 'move', player, fromRow, fromCol, toRow, toCol };
        let winner = null, reason = '';
        if (board[toRow][toCol] && allPaired(next, 3 - piece)) {
            winner = slotFromSide(other);
            reason = '成双';
        } else if (!next.some(line => line.includes(3 - piece))) {
            winner = player;
            reason = '全歼';
        } else if (allPaired(next, piece)) {
            winner = player;
            reason = '成双';
        } else if (!canMove(next, other)) {
            winner = player;
            reason = '对方无棋可走';
        }
        const recordResultText = winner ? (winner === 'player1' ? '白胜' : '黑胜') + '（' + reason + '）' : null;
        return { board: next, sideToMove: other, lastMove, winner, recordResultText };
    }

    function replayTurn(pos, move) {
        return move?.player === slotFromSide(pos.sideToMove) ? play(pos, move) : null;
    }

    return { DEFAULT_N, isValidSize, copyBoard, slotFromSide, pieceSide, oppositeSide,
        createInitialBoard, validOpening, canMove, movesFrom, play, replayTurn };
})();

class PairingRoom extends QiTwoPlayerRoomBase {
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
            numberOfHands: this.getMoveCount() + 1,
            lastFrom: last ? { row: last.fromRow, col: last.fromCol } : null,
            lastTo: last ? { row: last.toRow, col: last.toCol } : null,
            lastMove: this.lastMove,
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
            gameType: '成双棋',
            gameId: 'pairing',
            boardSize: this.boardSize,
            boardRows: this.boardSize,
            boardCols: this.boardSize,
            initialBoard: this.openingBoard || R.createInitialBoard(this.boardSize),
            moves: this.moveHistory.slice(),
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

    applyEditBoard(ws, msg) {
        if (!R.validOpening(msg.board, this.boardSize)) {
            this.sendState(ws);
            return;
        }
        qiProtocol.applyOpeningBoard(this, msg.board, 'grid2d');
    }

    onMatchStarted() {
        if (!R.canMove(this.board, 'white')) {
            this.winner = 'player2';
            this.gameOver = true;
            this.recordResultText = '黑胜（白方无子可动）';
        }
    }

    _commit(result) {
        this.historyBoards.push(this.board);
        Object.assign(this, result);
        this.currentPlayer = this.sideToMove === 'white' ? 1 : 2;
        this.moveHistory.push(this.lastMove);
        this.pendingUndo = null;
        if (this.winner) {
            this.gameOver = true;
            this._stopClockTicker();
        }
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
        this.sideToMove = last.player === 'player1' ? 'white' : 'black';
        this.currentPlayer = last.player === 'player1' ? 1 : 2;
        this.lastMove = this.moveHistory.at(-1) || null;
        this._syncClockAfterTurnChange();
        this.broadcast({ type: 'broadcast', action: 'undoAccept', ...this.getState() });
    }

    setBoardSize(newSize, requesterWs) {
        const n = Number(newSize);
        if (!R.isValidSize(n)) {
            requesterWs.send(JSON.stringify({ type: 'error', message: '棋盘大小无效（需为 5～15 路奇数）。' }));
            return false;
        }
        if (!qiProtocol.canChangeRoomSettings(this)) return false;
        this.boardSize = this.boardRows = this.boardCols = n;
        qiProtocol.prepareRoomSettingsChange(this);
        this.broadcast({ type: 'boardSizeChanged', ...this.getState() });
        return true;
    }

    importRecord(data, requesterWs) {
        const reject = message => requesterWs.send(JSON.stringify({ type: 'error', message }));
        if (data?.gameId !== 'pairing' || !Array.isArray(data.moves)) return reject('需要成双棋棋谱。');
        const n = data.boardSize ?? R.DEFAULT_N;
        if (!R.isValidSize(n)) return reject('棋谱中的棋盘大小无效。');

        // 先在临时局面验证，保证无效棋谱不会改动房间。
        const opening = data.initialBoard ?? R.createInitialBoard(n);
        if (!R.validOpening(opening, n)) return reject('棋谱初始局面无效。');
        let pos = { board: R.copyBoard(opening), sideToMove: 'white', lastMove: null };
        const historyBoards = [], moveHistory = [];
        for (const [i, raw] of data.moves.entries()) {
            historyBoards.push(pos.board);
            pos = R.replayTurn(pos, raw);
            if (!pos) return reject('棋谱第' + (i + 1) + '手不合法。');
            moveHistory.push(pos.lastMove);
        }
        this.boardSize = this.boardRows = this.boardCols = n;
        this.resetToEmpty();
        this.openingBoard = R.copyBoard(opening);
        this.historyBoards = historyBoards;
        this.moveHistory = moveHistory;
        Object.assign(this, pos);
        this.currentPlayer = this.sideToMove === 'white' ? 1 : 2;
        this.gameOver = !!this.winner;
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
                this.setBoardSize(msg.size, ws);
                break;
            case 'move': {
                if (this.gameOver) return;
                if (!this._timeAllowsPlay(slot)) return;
                if (!this._drainClockBeforeMove(slot)) return;
                const next = R.play(this, msg);
                if (!next) return;
                this._commit(next);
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
        room.gameLogic = new PairingRoom(room);
        qiBoardSeatOverlay.install(room.gameLogic);
        room.applyRecordMove = (scratch, _slot, move) => {
            const game = scratch.gameLogic;
            const next = R.replayTurn(game, move);
            if (next) game._commit(next);
        };
        room.maxPlayers = 2;
    }
};
