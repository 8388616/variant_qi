const {
    QiTwoPlayerRoomBase,
    qiProtocol,
    qiMatchTimeControl,
    qiWinnerResultText,
    qiBoardSeatOverlay
} = require('../common');

// 规则与棋种表由房间插件的无 DOM 部分导出，避免维护两份走法表。
const plugin = require.resolve('../public/room-plugins/taikyoku-shogi-room');
delete require.cache[plugin]; // 新建房间与 games 目录同步热更新，已开局房间保留原规则。
const R = require(plugin);

class TaikyokuShogiRoom extends QiTwoPlayerRoomBase {
    constructor(room) {
        super(room);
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
                this.recordResultText = lostSlot === 'player1' ? '先手超时，后手胜' : '后手超时，先手胜';
                this.broadcast({ type: 'broadcast', action: 'timeLoss', player: lostSlot, winner: winnerSlot, ...this.getState() });
                return;
            }
            this._broadcastClock();
        }, 1000);
    }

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
            this.recordResultText = lostSlot === 'player1' ? '先手超时，后手胜' : '后手超时，先手胜';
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

    getMoveCount() { return this.moveHistory.length; }

    getState() {
        return {
            board: this.board,
            boardSize: R.BOARD_W,
            boardRows: R.BOARD_H,
            boardCols: R.BOARD_W,
            sideToMove: this.sideToMove,
            currentPlayer: this.sideToMove === 'red' ? 1 : 2,
            numberOfHands: this.moveHistory.length + 1,
            lastFrom: this.lastFrom,
            lastTo: this.lastTo,
            lastMoveMarkers: this.lastTo ? [{ row: this.lastTo.row, col: this.lastTo.col, color: this.sideToMove === 'red' ? 2 : 1 }] : [],
            gameOver: this.gameOver,
            winner: this.winner,
            moveCoords: this.wireMoveCoords(),
            matchTime: {
                negotiation: this.tcNego,
                settings: this.tcSettings,
                clock: this.tcClock && this.tcClock.timed ? qiMatchTimeControl.snapshotForClient(this.tcClock) : null
            },
            matchStarted: this.matchStarted,
            recordResultText: this.recordResultText,
            slots: {
                player1: !!this.room.getPlayerBySlot('player1'),
                player2: !!this.room.getPlayerBySlot('player2')
            }
        };
    }

    wireMoveCoords() {
        return this.moveHistory.map(m => ({ ...m }));
    }

    exportRecord() {
        return {
            format: 'muzei',
            version: 2,
            gameType: '大局将棋',
            gameId: 'taikyoku-shogi',
            boardRows: R.BOARD_H,
            boardCols: R.BOARD_W,
            moves: this.wireMoveCoords(),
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
        this.board = R.createInitialBoard();
        this.boardSize = R.BOARD_W;
        this.sideToMove = 'red';
        this.currentPlayer = 1;
        this.undoChanges = [];
        this.lastFrom = null;
        this.lastTo = null;
        this.moveHistory = [];
        this.gameOver = false;
        this.winner = null;
        this.recordResultText = null;
        this.pendingNewGame = null;
        this.pendingUndo = null;
        this.pendingDraw = null;
        this.slotJoinedAt = { player1: null, player2: null };
        this.tcNego = null;
        this.tcSettings = null;
        this.tcClock = null;
        this.matchStarted = false;
        this.hostWs = null;
        this._stopClockTicker();
    }

    _endGame(winnerSlot, resultText) {
        this.gameOver = true;
        this.winner = winnerSlot;
        this.recordResultText = resultText;
        this._stopClockTicker();
    }

    _applyMoveCore(slot, msg) {
        if (this.gameOver || slot !== R.slotFromSide(this.sideToMove)) return false;
        const { fromRow, fromCol, toRow, toCol, via = null } = msg;
        const applied = R.play(this.board, this.sideToMove, msg);
        if (!applied) return false;
        this.undoChanges.push(applied.changes);
        this.board = applied.board;
        this.lastFrom = { row:fromRow, col:fromCol };
        this.lastTo = { row:toRow, col:toCol };
        this.moveHistory.push({
            type:'move', player:slot, fromRow, fromCol, toRow, toCol,
            ...(via === null ? {} : { via }), promote:applied.promote, piece:applied.placed
        });
        this.sideToMove = R.oppositeSide(this.sideToMove);
        this.currentPlayer = 3 - this.currentPlayer;
        if (!R.hasRoyal(this.board, this.sideToMove)) this._endGame(slot, qiWinnerResultText(this, slot));
        return true;
    }

    importRecord(data, requesterWs) {
        const fail = message => requesterWs.send(JSON.stringify({ type:'error', message }));
        if (data?.gameId !== 'taikyoku-shogi' || !Array.isArray(data.moves)) {
            return fail('需要大局将棋棋谱。');
        }
        // 在独立棋盘验证全部着法，导入失败时保留房间中的原局面。
        const replay = new TaikyokuShogiRoom(this.room);
        for (const [i, m] of data.moves.entries()) {
            if (m?.type !== 'move' || !replay._applyMoveCore(m.player, m)) {
                return fail('棋谱第' + (i+1) + '手不合法。');
            }
        }
        this.resetToEmpty();
        for (const key of ['board','undoChanges','moveHistory','sideToMove','currentPlayer',
            'lastFrom','lastTo','gameOver','winner','recordResultText']) this[key] = replay[key];
        if (!this.gameOver && ['player1','player2','draw'].includes(data.result)) {
            this._endGame(data.result, data.resultText || (data.result === 'draw' ? '和棋' : qiWinnerResultText(this,data.result)));
        }
        if (this.moveHistory.length || this.gameOver) {
            this.matchStarted = true;
            this.tcSettings = { timed:false };
        }
        this.broadcast({ type:'importSuccess', ...this.getState(),
            replayData:{ moves:this.wireMoveCoords(), resultText:this.recordResultText } });
    }

    /** 聊天和对局结果使用将棋的先后手称呼。 */
    getChatSideLabel(slot) {
        return slot === 'player1' ? '先手' : (slot === 'player2' ? '后手' : String(slot));
    }

    handleMessage(ws, msg) {
        const slot = this.room.getSlotByWs(ws);
        switch (msg.type) {
            case 'selectColor': qiProtocol.selectColor(this, ws, msg); break;
            case 'timeControlSubmit': this._handleTimeControlSubmit(ws, msg); break;
            case 'timeControlAccept': this._handleTimeControlAccept(ws); break;
            case 'exportRecord': qiProtocol.exportRecord(this, ws); break;
            case 'importRecord': qiProtocol.importRecord(this, ws, msg); break;
            case 'resetRoom': qiProtocol.resetRoomToEmpty(this, ws); break;
            case 'move': {
                if (this.gameOver || !this._timeAllowsPlay(slot) || !this._drainClockBeforeMove(slot)) return;
                if (!this._applyMoveCore(slot, msg)) return;
                this.pendingUndo = null;
                if (!this.gameOver) this._syncClockAfterTurnChange();
                this.broadcast({ type:'broadcast', action:'move', ...this.getState() });
                break;
            }
            case 'requestUndo':
            case 'undoResponse':
                return qiProtocol.handleHistoryUndo(this, ws, msg, slot);
            case 'resign':
                if (slot && !this.gameOver) {
                    this.recordResultText = slot === 'player1' ? '先手认输，后手胜' : '后手认输，先手胜';
                    this._stopClockTicker();
                }
                qiProtocol.resign(this, ws, slot);
                break;
            case 'requestNewGame': qiProtocol.requestNewGame(this, ws, slot); break;
            case 'newGameResponse': qiProtocol.newGameResponse(this, ws, msg); break;
            case 'requestDraw': qiProtocol.requestDraw(this, ws, slot); break;
            case 'drawResponse':
                qiProtocol.drawResponse(this, ws, msg, {
                    onDrawResolved: () => {
                        this.recordResultText = '双方同意作和';
                        this._stopClockTicker();
                    }
                });
                break;
            default: break;
        }
    }

    _undoOne() {
        if (!this.undoChanges.length) return;
        for (const [r,c,old] of this.undoChanges.pop().reverse()) this.board[r][c] = old;
        this.sideToMove = R.sideFromSlot(this.moveHistory.pop().player);
        this.currentPlayer = this.sideToMove === 'red' ? 1 : 2;
        const last = this.moveHistory.at(-1);
        this.lastFrom = last ? { row:last.fromRow, col:last.fromCol } : null;
        this.lastTo = last ? { row:last.toRow, col:last.toCol } : null;
        this.gameOver = false;
        this.winner = null;
        this.recordResultText = null;
    }

    resetGame() {
        this.resetToEmpty();
        qiProtocol.releaseAllSeats(this);
        this.broadcast({ type: 'newGameStarted', ...this.getState(), slots: { player1: false, player2: false } });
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
        room.gameLogic = new TaikyokuShogiRoom(room);
        qiBoardSeatOverlay.install(room.gameLogic);
        room.maxPlayers = 2;
    },
    // 供测试
    _rules: R
};
