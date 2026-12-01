
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const directory = process.argv[2];
if (!directory) {
    console.error('Usage: node check-coin-weiqi-conformance.js <conformance-directory>');
    process.exit(1);
}

const load = name => JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8'));
const unpack = stones => stones.map(([x, y, color]) => ({ x, y, color }));
const pack = stones => stones.map(({ x, y, color }) => [x, y, color]);
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const stoneKeys = stones => stones.map(stone => JSON.stringify(stone)).sort();
const sameStones = (a, b) => equal(stoneKeys(pack(a)), stoneKeys(b));
const near = (a, b) => Math.abs(a - b) <= 1e-9;

function status(result) {
    if (result.ok) return 'ok';
    if (/非法坐标/.test(result.reason)) return 'nonfinite';
    if (/超出棋盘/.test(result.reason)) return 'outside';
    if (/重叠/.test(result.reason)) return 'overlap';
    if (/自杀/.test(result.reason)) return 'suicide';
    if (/提回/.test(result.reason)) return 'basic_ko';
    if (/同构/.test(result.reason)) return 'superko';
    return result.reason;
}

// 从各自文件加载内嵌规则，直接检验服务端与浏览器使用的实现。
function loadInlineRules(file) {
    const source = fs.readFileSync(path.join(__dirname, file), 'utf8');
    const match = /^([ \t]*)const coinRules = \(\(\) => \{[\s\S]*?^\1\}\)\(\);/m.exec(source);
    if (!match) throw new Error('Missing inline Coin Go rules: ' + file);
    return vm.runInThisContext('(function () {\n' + match[0] + '\nreturn coinRules;\n})();', { filename: file });
}

function checkRules(coin) {
    let checks = 0;
    let failures = 0;
    function check(condition, message) {
        checks++;
        if (!condition && failures++ < 30) console.error(message);
    }

    function run(file, test) {
        const before = checks, failedBefore = failures;
        test(load(file));
        console.log(file + ' ' + (failures - failedBefore) + ' differences / ' + (checks - before) + ' checks');
    }

    run('moves.json', ({ games }) => {
        for (const [gi, game] of games.entries()) {
            const state = coin.newGame(game.L, game.komi);
            for (const [ai, attempt] of game.attempts.entries()) {
                const label = 'game ' + (gi + 1) + ', attempt ' + (ai + 1);
                check(state.toPlay === attempt.color, label + ': color');
                if (attempt.pass) {
                    const result = coin.pass(state);
                    check(result.ok && result.gameOver === attempt.gameOver, label + ': pass');
                    continue;
                }
                const before = state.stones;
                const ko = coin.koStone(state);
                check(equal(ko && [ko.x, ko.y], attempt.koStone ?? null), label + ': basic-ko stone');
                const result = coin.play(state, attempt.x, attempt.y);
                const actual = status(result);
                check(actual === attempt.status, label + ': expected ' + attempt.status + ', got ' + actual);
                if (actual !== attempt.status) break;
                if (result.ok) {
                    const removed = before.filter(stone => !result.stones.includes(stone));
                    check(result.captured === attempt.captured && result.x === attempt.placed[0]
                        && result.y === attempt.placed[1] && sameStones(removed, attempt.removed), label + ': capture / placement');
                } else {
                    check(state.stones === before && state.toPlay === attempt.color, label + ': illegal move changed state');
                }
            }
            check(state.gameOver === game.final.gameOver && sameStones(state.stones, game.final.stones), 'game ' + (gi + 1) + ': final state');
        }
    });

    run('records.json', ({ records }) => {
        for (const [ri, record] of records.entries()) {
            const state = coin.newGame(record.L, record.komi);
            for (const [i, move] of record.moves.entries()) {
                const result = move === null ? coin.pass(state) : coin.play(state, ...move);
                check(result.ok && (move === null || result.captured === record.captured[i]), 'record ' + (ri + 1) + ', move ' + (i + 1));
                if (!result.ok) break;
            }
            const final = record.final;
            const score = coin.scoreGame(state.stones, state.L, state.komi);
            check(state.gameOver === final.gameOver && sameStones(state.stones, final.stones), 'record ' + (ri + 1) + ': final state');
            check(['black', 'white', 'diff'].every(key => near(score[key], final[key])) && score.winner === final.winner, 'record ' + (ri + 1) + ': final score');
        }
    });

    run('positions.json', ({ positions }) => {
        for (const [pi, position] of positions.entries()) {
            const stones = unpack(position.stones), L = position.L;
            const label = 'position ' + (pi + 1);
            const groups = coin.groups(stones).map(group => group.sort((a, b) => a - b)).sort((a, b) => a[0] - b[0]);
            check(groups.length === position.groups.length && groups.every((group, i) =>
                equal(group, position.groups[i].stones) && coin.hasRoom(stones, group, L) === position.groups[i].room), label + ': groups');
            stones.forEach((_, i) => {
                const arcs = coin.freeArcs(stones, i, L);
                const length = arcs.reduce((sum, [start, end]) => sum + (end - start), 0);
                const info = position.stoneInfo[i];
                check((arcs.length > 0) === info.hasFreePoint && near(length, info.freeLength), label + ', stone ' + i + ': free arcs');
            });
            const edges = coin.koGraph(stones, L).flatMap((neighbors, i) =>
                neighbors.filter(([j]) => j > i).map(([j, type]) => [i, j, type]));
            edges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
            check(equal(edges, position.koEdges), label + ': ko graph');
            for (const N of [256, 512]) {
                const { owner } = coin.computeTerritory(stones, L, N);
                const count = [0, 0, 0, 0];
                for (const color of owner) count[color]++;
                const expected = position.raster['N' + N];
                check(count[1] === expected.black && count[2] === expected.white && count[3] === expected.mixed, label + ': raster ' + N);
            }
            const score = coin.scoreGame(stones, L, 0), expected = position.scoreGame;
            check(['black', 'white', 'mixed', 'diff'].every(key => near(score[key], expected[key]))
                && ['winner', 'converged', 'uncertain'].every(key => score[key] === expected[key]), label + ': scoreGame');
            const exact = coin.exactAreas(stones, L);
            check(near(exact.black, position.exact.black) && near(exact.white, position.exact.white), label + ': exact area');
        }
    });

    run('ko-pairs.json', ({ pairs }) => {
        for (const [i, { L, a, b, iso }] of pairs.entries()) {
            const actual = coin.graphKey(unpack(a), L) === coin.graphKey(unpack(b), L);
            check(actual === iso, 'ko pair ' + (i + 1));
        }
    });

    console.log(failures + ' differences / ' + checks + ' checks total');
    return failures;
}

let failures = 0;
for (const file of ['games/coin-weiqi.js', 'public/room-plugins/coin-weiqi-room.js']) {
    console.log(file);
    failures += checkRules(loadInlineRules(file));
}
process.exitCode = failures ? 1 : 0;
