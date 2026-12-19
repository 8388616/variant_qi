'use strict';

const { WeiqiRoom } = require('./weiqi');
const { qiBoardSeatOverlay, qiProtocol, applyInitialPositionCompact,
    computeNearestWeiqiLead, squareWeiqiScoringOps } = require('../common');

const ID = 'bidding-weiqi';
const slotOf = color => color === 1 ? 'player1' : 'player2';

class BiddingWeiqiRoom extends WeiqiRoom {
    constructor(room, size) {
        super(room, size);
        this.resetBids();
    }

    resetBids() {
        this.bidPoints = { player1: 0, player2: 0 };
        this.auction = { price: 0, passed: false, placing: false };
        this.legal = null;
    }

    resetToEmpty() {
        this.resetBids();
        super.resetToEmpty();
    }

    resetGame() {
        this.resetBids();
        super.resetGame();
    }

    afterEditBoard() {
        this.resetBids();
    }

    // 每手完成后的行动方是下一轮先叫者。中途加叫不写入禁全同历史。
    superkoPhaseAt(ply) {
        if (!ply) return 1;
        const mover = this.moveHistory[ply - 1];
        return mover ? (mover === 'player1' ? 2 : 1) : 3 - this.currentPlayer;
    }

    canMove(color) {
        for (let row = 0; row < this.boardSize; row++) {
            for (let col = 0; col < this.boardSize; col++) {
                if (this.board[row][col]) continue;
                const board = this.tryPlaceStone(this.board, row, col, color);
                if (board && !this.historyBoardSet.has(this.boardToString(board))) return true;
            }
        }
        return false;
    }

    beginAuction() {
        this.currentPlayer = this.moveHistory.at(-1) === 'player1' ? 2 : 1;
        this.auction = { price: 0, passed: false, placing: false };
        // 棋盘在竞叫中保持不变，每方每轮只检查一次。
        const first = this.currentPlayer;
        const firstCanPlay = this.canMove(first);
        this.currentPlayer = 3 - first;
        const secondCanPlay = this.canMove(this.currentPlayer);
        this.legal = { [first]: firstCanPlay, [3 - first]: secondCanPlay };
        if (firstCanPlay) this.currentPlayer = first;
        else if (secondCanPlay) this.auction.passed = true;
        else this.finishScoring();
    }

    onMatchStarted() {
        this.beginAuction();
        if (!this.gameOver && this.auction.passed) this.sendAuction();
    }

    computeLead() {
        const { lead } = computeNearestWeiqiLead(this.board, 0, squareWeiqiScoringOps(this.boardSize));
        return lead + this.bidPoints.player1 - this.bidPoints.player2;
    }

    finishScoring() {
        const lead = this.computeLead();
        this.gameOver = true;
        this.winner = lead > 0 ? 'player1' : lead < 0 ? 'player2' : 'draw';
        this.setScoreResultTextByLead(lead);
        this._stopClockTicker();
    }

    getState() {
        return { ...super.getState(), komi: 0, auction: { ...this.auction }, bidPoints: { ...this.bidPoints } };
    }

    sendAuction() {
        this.broadcast(this.gameOver
            ? { type: 'broadcast', action: 'endAgreed', ...this.getState() }
            : { type: 'gameState', ...this.getState() });
    }

    award() {
        this.auction.placing = true;
        this.bidPoints[slotOf(3 - this.currentPlayer)] += this.auction.price;
    }

    bid(ws, msg, slot) {
        const a = this.auction;
        if (a.placing || msg.hand !== this.moveCoords.length + 1 || msg.price !== a.price
            || msg.passed !== a.passed) return;
        const decline = msg.type === 'declineBid';
        if (!decline && (!Number.isInteger(msg.amount) || msg.amount <= a.price || msg.amount > this.boardSize ** 2)) {
            ws.send(JSON.stringify({ type: 'error', message: '叫点必须高于当前叫点，且不能超过棋盘总点数。' }));
            return;
        }
        if (!this._drainClockBeforeMove(slot)) return;
        if (decline && !a.price && (a.passed || this.legal?.[3 - this.currentPlayer] === false)) {
            this.finishScoring();
        } else {
            this.pendingEnd = null;
            this.currentPlayer = 3 - this.currentPlayer;
            if (!decline) {
                a.price = msg.amount;
                a.passed = false;
                if (this.legal?.[this.currentPlayer] === false) {
                    this.currentPlayer = 3 - this.currentPlayer;
                    this.award();
                }
            } else if (a.price) this.award();
            else a.passed = true;

            // 已扣完前一方的时间。只切换计时方，不调用会重置双方读秒的 setActiveSlot。
            if (this.tcClock?.timed) this.tcClock.activeSlot = slotOf(this.currentPlayer);
        }
        this.sendAuction();
    }

    handleMessage(ws, msg) {
        if (msg.type === 'pass') return;
        const slot = this.room.getSlotByWs(ws);
        if (msg.type === 'bid' || msg.type === 'declineBid' || msg.type === 'move') {
            if (slot !== slotOf(this.currentPlayer) || !this._timeAllowsPlay(slot) || this.pendingScore) return;
            if (msg.type !== 'move') return this.bid(ws, msg, slot);
            if (!this.auction.placing || !Number.isInteger(msg.row) || !Number.isInteger(msg.col)) return;
            return qiProtocol.weiqiMove(this, ws, msg, slot, {
                beforeCommit: () => this._drainClockBeforeMove(slot),
                afterPlace: () => {
                    this.moveCoords.at(-1).bid = this.auction.price;
                    this.beginAuction();
                    this._syncClockAfterTurnChange();
                    return true; // beginAuction 已确定下一位操作者
                }
            });
        }
        if (msg.type === 'requestEnd' && (!this.matchStarted || this.gameOver || this.auction.placing || this.pendingScore)) return;
        if (msg.type === 'endResponse' && (this.pendingEnd?.opponent !== ws || this.gameOver || this.auction.placing)) return;
        if (msg.type === 'undoResponse' && (!slot || this.pendingUndo?.requester === ws || this.gameOver || this.pendingScore)) return;
        return super.handleMessage(ws, msg);
    }

    performUndo(steps) {
        const keep = this.moveCoords.length - steps;
        if (steps <= 0 || keep < 0) return;
        this.historyBoardSet.rewind(keep);
        this.lastMoveMarkers = this.historyMarkers[keep] || [];
        for (const history of [this.historyBoards, this.historyMarkers, this.moveHistory, this.moveCoords])
            history.length = keep;
        this.board = this.copyBoard(this.historyBoards.at(-1) || this.openingBoard);
        this.resetBids();
        for (const m of this.moveCoords) this.bidPoints[m.player === 'player1' ? 'player2' : 'player1'] += m.bid;
        this.beginAuction();
        this._syncClockAfterTurnChange();
        this.broadcast({ type: 'broadcast', action: 'undoAccept', ...this.getState() });
    }

    exportRecord() {
        // 将成交价和每手执子方一起写入，分支也能独立回放。
        const record = { ...super.exportRecord(), gameId: ID, gameType: '竞叫围棋', komi: 0,
            moves: this.moveCoords.map(m => ({ ...m })) };
        if (this.auction.price || (!this.gameOver && this.auction.passed))
            record.auction = { ...this.auction, player: this.currentPlayer, hand: this.moveCoords.length + 1 };
        return record;
    }

    importRecord(data, ws) {
        const fail = message => ws.send(JSON.stringify({ type: 'error', message }));
        const size = data?.boardSize;
        if (data?.gameId !== ID || !Number.isInteger(size) || size < 7 || size > 21
            || !Array.isArray(data.moves)
            || (data.initialPosition != null && (!Array.isArray(data.initialPosition)
                || data.initialPosition.some(p => typeof p !== 'string' || !/^[BW]\d+,\d+$/.test(p)))))
            return fail('竞叫围棋棋谱格式无效。');

        // 先在独立棋盘上按实际执子方重放，连续两手可以同色。
        const replay = new BiddingWeiqiRoom(this.room, size);
        applyInitialPositionCompact(replay.board, size, data.initialPosition);
        replay.openingBoard = replay.copyBoard(replay.board);
        for (const [i, m] of data.moves.entries()) {
            const price = m?.bid;
            const error = '棋谱第' + (i + 1) + '手的落子或叫点无效。';
            if (m?.type !== 'move' || !['player1', 'player2'].includes(m.player)
                || !Number.isInteger(price) || price < 1 || price > size * size
                || !Number.isInteger(m.row) || !Number.isInteger(m.col) || replay.board[m.row]?.[m.col] !== 0)
                return fail(error);
            const color = replay.currentPlayer = m.player === 'player1' ? 1 : 2;
            const next = replay.tryPlaceStone(replay.board, m.row, m.col, color);
            if (!next || replay.historyBoardSet.has(replay.boardToString(next))) return fail(error);
            replay.historyBoardSet.add(replay.boardToString(next));
            replay.historyBoards.push(next);
            replay.historyMarkers.push(replay.lastMoveMarkers);
            replay.lastMoveMarkers = [{ row: m.row, col: m.col, color }];
            replay.board = next;
            replay.moveHistory.push(m.player);
            replay.moveCoords.push({ type: 'move', player: m.player, row: m.row, col: m.col, bid: price });
            replay.bidPoints[slotOf(3 - color)] += price;
        }
        replay.beginAuction();
        const a = data.auction;
        if (a && a.hand === data.moves.length + 1 && !replay.gameOver) {
            const first = replay.moveHistory.at(-1) === 'player1' ? 2 : 1;
            const bidder = a.placing ? a.player : 3 - a.player;
            if (![1, 2].includes(a.player) || !Number.isInteger(a.price) || a.price < 0 || a.price > size * size
                || typeof a.passed !== 'boolean' || typeof a.placing !== 'boolean'
                || (a.price ? a.passed || !replay.legal[bidder]
                    : a.placing || !a.passed || a.player === first || !replay.legal[a.player]))
                return fail('棋谱中的竞叫状态无效。');
            replay.currentPlayer = a.player;
            replay.auction = { price: a.price, passed: a.passed, placing: false };
            if (a.placing) replay.award();
        }
        this.resetToEmpty();
        for (const key of ['boardSize', 'board', 'openingBoard', 'currentPlayer', 'historyBoards', 'historyBoardSet',
            'historyMarkers', 'lastMoveMarkers', 'moveHistory', 'moveCoords', 'auction', 'bidPoints', 'legal'])
            this[key] = replay[key];
        this.historyBoardSet.game = this;
        this.board = this.copyBoard(this.board);
        this.gameOver = !!(data.result || data.resultText || replay.gameOver);
        this.winner = data.result || replay.winner;
        this.recordResultText = data.resultText || replay.recordResultText;
        if (data.timeControl) {
            const tc = data.timeControl;
            this.tcSettings = tc.enabled ? { timed: true, mainMinutes: tc.mainMinutes,
                byoyomiSeconds: tc.byoyomiSeconds, maxTimeouts: tc.maxTimeouts } : { timed: false };
            this.matchStarted = true;
        }
        this.broadcast({ type: 'importSuccess', ...this.getState(),
            replayData: { initialPosition: data.initialPosition || [], moves: this.moveCoords } });
    }
}

module.exports = {
    initRoom(room) {
        room.gameLogic = new BiddingWeiqiRoom(room);
        room.maxPlayers = 2;
        qiBoardSeatOverlay.install(room.gameLogic);
        qiProtocol.installStandardEditBoard(room.gameLogic);
        // 棋谱编辑只修改临时盘，编辑者指定这一手的成交价及落子方。
        room.applyRecordMove = (scratch, _slot, move) => {
            const game = scratch.gameLogic;
            if (move.type !== 'move' || !['player1', 'player2'].includes(move.player)
                || !Number.isInteger(move.bid) || move.bid < 1 || move.bid > game.boardSize ** 2) return;
            game.currentPlayer = move.player === 'player1' ? 1 : 2;
            game.auction = { price: move.bid, passed: false, placing: true };
            game.handleMessage(scratch.getPlayerBySlot(move.player), move);
        };
    }
};
