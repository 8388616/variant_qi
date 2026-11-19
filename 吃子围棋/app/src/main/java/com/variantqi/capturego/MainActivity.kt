package com.variantqi.capturego

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.SharedPreferences
import android.content.res.Configuration
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.View
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import com.variantqi.capturego.databinding.ActivityMainBinding
import com.variantqi.capturego.game.BLACK
import com.variantqi.capturego.game.BoardGeometry
import com.variantqi.capturego.game.EndReason
import com.variantqi.capturego.game.GameClock
import com.variantqi.capturego.game.GameResult
import com.variantqi.capturego.game.GameSession
import com.variantqi.capturego.game.ImportedRecord
import com.variantqi.capturego.game.MuzeiRecord
import com.variantqi.capturego.game.Phase
import com.variantqi.capturego.game.PlayOutcome
import com.variantqi.capturego.game.RecordReplayer
import com.variantqi.capturego.game.ReplayResult
import com.variantqi.capturego.game.Scoring
import com.variantqi.capturego.game.Sgf
import com.variantqi.capturego.game.WHITE
import com.variantqi.capturego.game.formatClock
import com.variantqi.capturego.game.formatZi
import com.variantqi.capturego.sound.Sounds
import com.variantqi.capturego.ui.Dialogs
import com.variantqi.capturego.ui.NewGameConfig
import com.variantqi.capturego.ui.applySelected
import com.variantqi.capturego.view.BoardThemes
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.abs

class MainActivity : AppCompatActivity() {

    private lateinit var b: ActivityMainBinding
    private lateinit var sounds: Sounds
    private lateinit var prefs: SharedPreferences

    private var session = GameSession(19, Scoring.komiForSize(19), 0, BLACK, null)
    private var clock: GameClock? = null
    private val ticker = Handler(Looper.getMainLooper())
    private var tickRunnable: Runnable? = null

    private var estimateOn = false
    private var estimateText = ""
    private var reviewStep = -1
    private var editing = false
    private var editColor = BLACK
    private var editBoard = IntArray(0)
    private var pendingMove = -1
    private var backPressedAt = 0L
    private var clockStarted = false
    private var lastUiMode = Configuration.UI_MODE_NIGHT_NO

    // ---------- 设置（全部落盘） ----------

    private var showCoord: Boolean
        get() = prefs.getBoolean("showCoord", false)
        set(v) = prefs.edit().putBoolean("showCoord", v).apply()

    private var showNumbers: Boolean
        get() = prefs.getBoolean("showNumbers", false)
        set(v) = prefs.edit().putBoolean("showNumbers", v).apply()

    private var soundOn: Boolean
        get() = prefs.getBoolean("sound", true)
        set(v) = prefs.edit().putBoolean("sound", v).apply()

    private var vibrateOn: Boolean
        get() = prefs.getBoolean("vibrate", true)
        set(v) = prefs.edit().putBoolean("vibrate", v).apply()

    private var confirmMove: Boolean
        get() = prefs.getBoolean("confirmMove", false)
        set(v) = prefs.edit().putBoolean("confirmMove", v).apply()

    private var confirmUndo: Boolean
        get() = prefs.getBoolean("confirmUndo", true)
        set(v) = prefs.edit().putBoolean("confirmUndo", v).apply()

    /** 棋盘外观；空串表示跟随深浅色 */
    private var themePref: String
        get() = prefs.getString("boardTheme", "") ?: ""
        set(v) = prefs.edit().putString("boardTheme", v).apply()

    private val isNight: Boolean
        get() = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
            Configuration.UI_MODE_NIGHT_YES

    private val palette
        get() = if (themePref.isEmpty()) BoardThemes.defaultFor(isNight).palette(isNight)
        else BoardThemes.byId(themePref).palette(isNight)

    // ---------- 生命周期 ----------

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        b = ActivityMainBinding.inflate(layoutInflater)
        setContentView(b.root)
        lastUiMode = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
        prefs = getSharedPreferences("capturego_settings", Context.MODE_PRIVATE)
        sounds = Sounds(this).also {
            it.soundEnabled = soundOn
            it.vibrateEnabled = vibrateOn
        }

        setupBoard()
        setupButtons()
        setupBack()

        restoreOrNew()
        refreshTheme()
        applyToBoard()
    }

    private fun setupBoard() {
        b.boardView.onPointTapped = { row, col -> onBoardTapped(row, col) }
    }

    private fun setupButtons() {
        b.btnNewGame.setOnClickListener { askNewGame() }
        b.btnEstimate.setOnClickListener { toggleEstimate() }
        b.btnCount.setOnClickListener { askCount() }
        b.btnDraw.setOnClickListener { askDraw() }
        b.btnResign.setOnClickListener { askResign() }
        b.btnUndo.setOnClickListener { askUndo() }
        b.btnPass.setOnClickListener { askPass() }
        b.btnReview.setOnClickListener { enterReview() }
        b.btnRecord.setOnClickListener { showRecordSheet() }
        b.btnMore.setOnClickListener { showMoreSheet() }
        b.btnRules.setOnClickListener {
            Dialogs.info(this, getString(R.string.rules_title), getString(R.string.rules_body) + "\n\n" + getString(R.string.rules_detail))
        }
        b.btnSettings.setOnClickListener { showSettingsSheet() }

        b.btnRevFirst.setOnClickListener { gotoReview(0) }
        b.btnRevPrev.setOnClickListener { gotoReview(reviewStep - 1) }
        b.btnRevNext.setOnClickListener { gotoReview(reviewStep + 1) }
        b.btnRevLast.setOnClickListener { gotoReview(session.moveCount) }
        b.btnRevExit.setOnClickListener { exitReview() }

        b.btnEditBlack.setOnClickListener { editColor = BLACK; refreshEditBar() }
        b.btnEditWhite.setOnClickListener { editColor = WHITE; refreshEditBar() }
        b.btnEditClear.setOnClickListener { editBoard = IntArray(session.size * session.size); showEditBoard() }
        b.btnEditCancel.setOnClickListener { exitEdit(false) }
        b.btnEditApply.setOnClickListener { exitEdit(true) }
    }

    private fun setupBack() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                when {
                    editing -> exitEdit(false)
                    reviewStep >= 0 -> exitReview()
                    else -> {
                        val now = System.currentTimeMillis()
                        if (now - backPressedAt < 2000) finish()
                        else {
                            backPressedAt = now
                            toast(getString(R.string.exit_confirm))
                        }
                    }
                }
            }
        })
    }

    override fun onPause() {
        super.onPause()
        pauseClock()
        saveState()
    }

    override fun onResume() {
        super.onResume()
        if (clockStarted) resumeClock()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        // 深浅色切换要让 values-night 重新生效，必须重建界面（对局状态在 onPause 已存档）
        val mode = newConfig.uiMode and Configuration.UI_MODE_NIGHT_MASK
        if (mode != lastUiMode) {
            lastUiMode = mode
            recreate()
            return
        }
        refreshTheme()
        applyToBoard()
    }

    override fun onDestroy() {
        super.onDestroy()
        stopTicker()
        sounds.release()
    }

    // ---------- 存档 / 恢复 ----------

    private fun saveState() {
        val rec = ImportedRecord(
            size = session.size,
            komi = session.komi,
            handicap = session.handicap,
            opening = session.initialBoard,
            firstPlayer = session.playerAt(0),
            moves = session.movesList().map {
                com.variantqi.capturego.game.ImportedMove(
                    it.mover,
                    if (it.isPass) -1 else session.geo.rowOf(it.index),
                    if (it.isPass) -1 else session.geo.colOf(it.index),
                    it.isPass,
                )
            },
            resultText = session.result?.text,
        )
        val cfg = lastConfig()
        Persist.save(
            this,
            size = rec.size,
            komi = rec.komi,
            handicap = rec.handicap,
            firstPlayer = rec.firstPlayer,
            opening = rec.opening,
            moves = rec.moves,
            resultText = rec.resultText,
            timed = clock != null,
            mainMinutes = cfg.mainMinutes,
            byoyomiSeconds = cfg.byoyomiSeconds,
            maxTimeouts = cfg.maxTimeouts,
            reviewStep = reviewStep,
        )
    }

    private fun restoreOrNew() {
        val saved = Persist.load(this)
        val replayed = saved?.let { RecordReplayer.replay(it.record) }
        if (saved != null && replayed is ReplayResult.Ok) {
            session = replayed.session
            b.boardView.setBoardSize(session.size)
            val timed = saved.timed
            setupClock(
                NewGameConfig(
                    size = session.size,
                    komi = session.komi,
                    handicap = session.handicap,
                    firstPlayer = session.playerAt(0),
                    timed = timed,
                    mainMinutes = saved.mainMinutes.coerceAtLeast(1),
                    byoyomiSeconds = saved.byoyomiSeconds,
                    maxTimeouts = saved.maxTimeouts,
                )
            )
        } else {
            session = GameSession(19, Scoring.komiForSize(19), 0, BLACK, null)
            b.boardView.setBoardSize(19)
            setupClock(lastConfig())
        }
    }

    /** 记住上次新局设置，新局对话框与恢复都用它 */
    private fun lastConfig(): NewGameConfig = NewGameConfig(
        size = prefs.getInt("lastSize", 19),
        komi = prefs.getFloat("lastKomi", Scoring.komiForSize(prefs.getInt("lastSize", 19)).toFloat()).toDouble(),
        handicap = prefs.getInt("lastHandicap", 0),
        firstPlayer = prefs.getInt("lastFirst", BLACK),
        timed = prefs.getBoolean("lastTimed", false),
        mainMinutes = prefs.getInt("lastMain", 30),
        byoyomiSeconds = prefs.getInt("lastByoyomi", 30),
        maxTimeouts = prefs.getInt("lastTimeouts", 3),
    )

    private fun rememberConfig(cfg: NewGameConfig) {
        prefs.edit()
            .putInt("lastSize", cfg.size)
            .putFloat("lastKomi", cfg.komi.toFloat())
            .putInt("lastHandicap", cfg.handicap)
            .putInt("lastFirst", cfg.firstPlayer)
            .putBoolean("lastTimed", cfg.timed)
            .putInt("lastMain", cfg.mainMinutes)
            .putInt("lastByoyomi", cfg.byoyomiSeconds)
            .putInt("lastTimeouts", cfg.maxTimeouts)
            .apply()
    }

    // ---------- 主题 / 刷新 ----------

    private fun refreshTheme() {
        b.boardView.palette = palette
    }

    private fun applyToBoard(animate: Boolean = false) {
        b.boardView.showCoordinates = showCoord
        b.boardView.showNumbers = showNumbers
        val numbers = if (showNumbers) session.stoneNumbers() else null
        val terr = if (estimateOn && reviewStep < 0) session.evaluate().territory else null
        b.boardView.setPosition(session.board, session.lastMove, numbers, terr, animate)
        updateTexts()
    }

    private fun updateTexts() {
        b.capsBlack.text = getString(R.string.captures_format, session.captures[BLACK])
        b.capsWhite.text = getString(R.string.captures_format, session.captures[WHITE])

        b.statusText.text = when {
            reviewStep >= 0 -> getString(R.string.review_title)
            editing -> getString(R.string.edit_hint)
            session.result != null -> getString(R.string.game_over_format, session.result!!.text)
            estimateOn -> estimateText
            else -> getString(R.string.turn_format, sideName(session.currentPlayer))
        }

        b.moveRecord.text = if (editing) "" else moveRecordText()

        val active = if (session.phase == Phase.PLAYING && reviewStep < 0 && !editing) session.currentPlayer else 0
        highlight(b.cardBlack, active == BLACK)
        highlight(b.cardWhite, active == WHITE)

        val playing = session.phase == Phase.PLAYING && reviewStep < 0 && !editing
        b.btnPass.isEnabled = playing
        b.btnUndo.isEnabled = session.canUndo() && reviewStep < 0 && !editing
        b.btnDraw.isEnabled = playing
        b.btnResign.isEnabled = playing
        b.btnCount.isEnabled = playing
        b.btnEstimate.isEnabled = playing
        for (btn in listOf(b.btnPass, b.btnUndo, b.btnDraw, b.btnResign, b.btnCount, b.btnEstimate)) {
            btn.alpha = if (btn.isEnabled) 1f else 0.45f
        }
        updateClockText()
    }

    private fun highlight(card: com.google.android.material.card.MaterialCardView, on: Boolean) {
        card.strokeColor = ContextCompat.getColor(this, if (on) R.color.coral else R.color.cream_line)
        card.strokeWidth = dp(if (on) 2 else 1)
    }

    private fun sideName(side: Int) = getString(if (side == BLACK) R.string.side_black else R.string.side_white)

    /** 棋盘下方那一行最近着手记录 */
    private fun moveRecordText(): String {
        val upto = if (reviewStep >= 0) reviewStep else session.moveCount
        if (upto == 0) return ""
        val from = (upto - 5).coerceAtLeast(0)
        val parts = ArrayList<String>(upto - from)
        for (step in (from + 1)..upto) {
            val m = session.moveAt(step - 1)
            val dot = if (m.mover == BLACK) "●" else "○"
            parts.add(
                if (m.isPass) "$step.$dot 虚着"
                else "$step.$dot " +
                    com.variantqi.capturego.view.BoardView.columnLabel(session.geo.colOf(m.index)) +
                    (session.size - session.geo.rowOf(m.index))
            )
        }
        return parts.joinToString("   ")
    }

    private fun updateClockText() {
        val c = clock
        if (c == null) {
            b.timeBlack.text = getString(R.string.untimed)
            b.timeWhite.text = getString(R.string.untimed)
            return
        }
        for (side in listOf(BLACK, WHITE)) {
            val text = when {
                c.inByoyomi(side) && c.byoyomiMs > 0 ->
                    getString(R.string.byoyomi_format, (c.byoyomiRemaining(side) + 999) / 1000, c.timeoutsRemaining(side))
                c.inByoyomi(side) -> getString(R.string.timeout_left_format, c.timeoutsRemaining(side))
                else -> formatClock(c.mainRemaining(side))
            }
            if (side == BLACK) b.timeBlack.text = text else b.timeWhite.text = text
        }
    }

    // ---------- 计时 ----------

    private fun setupClock(cfg: NewGameConfig) {
        stopTicker()
        clock?.stop()
        clock = if (cfg.timed) {
            GameClock(cfg.mainMinutes, cfg.byoyomiSeconds, cfg.maxTimeouts).also {
                if (session.phase == Phase.PLAYING) it.start(session.currentPlayer, System.currentTimeMillis())
            }
        } else null
        clockStarted = cfg.timed
        if (cfg.timed && session.phase == Phase.PLAYING) startTicker()
        updateClockText()
    }

    private fun startTicker() {
        stopTicker()
        val r = object : Runnable {
            override fun run() {
                val c = clock ?: return
                if (c.isOver) return
                val lost = c.settle(System.currentTimeMillis())
                if (lost) {
                    stopTicker()
                    onGameOver(session.finishByTimeout(c.loser), silent = false)
                } else {
                    updateClockText()
                    ticker.postDelayed(this, 250)
                }
            }
        }
        tickRunnable = r
        ticker.postDelayed(r, 250)
    }

    private fun stopTicker() {
        tickRunnable?.let { ticker.removeCallbacks(it) }
        tickRunnable = null
    }

    private fun pauseClock() {
        clock?.pause(System.currentTimeMillis())
    }

    private fun resumeClock() {
        clock?.resume(System.currentTimeMillis())
    }

    // ---------- 落子 ----------

    private fun onBoardTapped(row: Int, col: Int) {
        if (editing) {
            toggleEditStone(row, col)
            return
        }
        if (reviewStep >= 0) {
            toast(getString(R.string.review_readonly))
            return
        }
        if (session.phase != Phase.PLAYING) {
            toast(getString(R.string.game_over_format, session.result?.text ?: ""))
            return
        }
        val idx = session.geo.index(row, col)
        if (confirmMove) {
            if (pendingMove != idx) {
                pendingMove = idx
                b.boardView.previewPoint = idx
                b.boardView.previewColor = session.currentPlayer
                toast(getString(R.string.toast_confirm_move))
                return
            }
        }
        pendingMove = -1
        b.boardView.previewPoint = -1
        doMove(row, col)
    }

    private fun doMove(row: Int, col: Int) {
        when (val out = session.playMove(row, col)) {
            is PlayOutcome.Rejected -> {
                toast(if (out.message == "禁全同。") getString(R.string.toast_ko) else out.message)
                sounds.vibrate(true)
            }
            is PlayOutcome.Played -> {
                applyToBoard(animate = true)
                if (out.captured > 0) {
                    sounds.play(Sounds.Cue.CAPTURE)
                    sounds.vibrate(false)
                } else if (out.selfCapture) {
                    sounds.play(Sounds.Cue.END)
                    sounds.vibrate(false)
                } else {
                    sounds.play(Sounds.Cue.STONE)
                    sounds.vibrate(true)
                }
                val fin = out.finished
                if (fin != null) {
                    onGameOver(fin)
                } else {
                    clock?.switchTo(session.currentPlayer, System.currentTimeMillis())
                }
            }
        }
    }

    private fun askPass() {
        when (val out = session.pass()) {
            is PlayOutcome.Rejected -> toast(out.message)
            is PlayOutcome.Played -> {
                sounds.play(Sounds.Cue.STONE, 0.5f)
                applyToBoard()
                clock?.switchTo(session.currentPlayer, System.currentTimeMillis())
                if (out.proposeScoring) askCount(auto = true)
            }
        }
    }

    private fun onGameOver(result: GameResult, silent: Boolean = false) {
        stopTicker()
        clock?.stop()
        estimateOn = false
        pendingMove = -1
        b.boardView.previewPoint = -1
        applyToBoard()
        if (!silent) sounds.play(Sounds.Cue.END)
        val detail = if (result.reason == EndReason.DRAW) {
            reasonLabel(EndReason.DRAW)
        } else {
            "${result.text} · ${reasonLabel(result.reason)}"
        }
        Dialogs.ask(
            this,
            getString(R.string.game_end_title),
            "${rectText(result)}\n\n$detail",
            getString(R.string.btn_play_again),
            getString(R.string.btn_look_board),
            onPositive = { askNewGame() },
            onNegative = {},
        )
    }

    private fun rectText(result: GameResult): String = when (result.winner) {
        0 -> "和棋"
        BLACK -> "黑方胜"
        else -> "白方胜"
    }

    private fun reasonLabel(reason: EndReason): String = when (reason) {
        EndReason.CAPTURE -> "提子即胜（提到对方任意一子立即获胜）"
        EndReason.SUICIDE -> "自杀多颗棋子，判负"
        EndReason.COUNTING -> "双方均未提子，按中国数子法计算"
        EndReason.RESIGN -> "认输"
        EndReason.DRAW -> "双方同意和棋"
        EndReason.TIMEOUT -> "超时判负"
    }

    // ---------- 申请类操作 ----------

    private fun askNewGame() {
        if (session.moveCount > 0 && session.phase == Phase.PLAYING) {
            Dialogs.ask(
                this,
                getString(R.string.btn_new_game),
                getString(R.string.ask_new_game),
                getString(R.string.btn_agree),
                getString(R.string.btn_reject),
                onPositive = { Dialogs.newGame(this, lastConfig()) { cfg -> startNewGame(cfg) } },
            )
        } else {
            Dialogs.newGame(this, lastConfig()) { cfg -> startNewGame(cfg) }
        }
    }

    private fun startNewGame(cfg: NewGameConfig) {
        val geo = BoardGeometry(cfg.size)
        val opening = IntArray(cfg.size * cfg.size)
        if (cfg.handicap >= 2) {
            for (idx in geo.handicapPoints(cfg.handicap)) opening[idx] = BLACK
        }
        session = GameSession(cfg.size, cfg.komi, cfg.handicap, cfg.firstPlayer, opening)
        estimateOn = false
        estimateText = ""
        reviewStep = -1
        editing = false
        pendingMove = -1
        b.boardView.previewPoint = -1
        b.boardView.setBoardSize(cfg.size)
        b.actionBar.visibility = View.VISIBLE
        b.reviewBar.visibility = View.GONE
        b.editBar.visibility = View.GONE
        b.boardView.interactive = true
        rememberConfig(cfg)
        setupClock(cfg)
        applyToBoard()
    }

    private fun toggleEstimate() {
        if (reviewStep >= 0) return
        if (estimateOn) {
            estimateOn = false
            estimateText = ""
            applyToBoard()
            return
        }
        val ev = session.evaluate()
        estimateOn = true
        estimateText = getString(
            R.string.estimate_format,
            formatZi(ev.score.blackTotal),
            formatZi(ev.score.whiteTotal),
            leadPhrase(ev.leadPoints),
        )
        applyToBoard()
    }

    private fun leadPhrase(lead: Double): String = when {
        abs(lead) < 0.001 -> getString(R.string.estimate_even)
        lead > 0 -> getString(R.string.estimate_black_leads, formatPoints(lead))
        else -> getString(R.string.estimate_white_leads, formatPoints(-lead))
    }

    private fun askCount(auto: Boolean = false) {
        if (session.phase != Phase.PLAYING) return
        pauseClock()
        val ev = session.evaluate()
        val message = buildString {
            append(
                getString(
                    R.string.count_detail,
                    formatZi(ev.score.blackTotal),
                    formatZi(ev.score.whiteTotal),
                    formatZi(session.komi),
                )
            )
            append("\n结果：")
            append(GameSession.countingResultText(ev.leadPoints))
            append("\n\n")
            append(getString(R.string.count_note))
        }
        Dialogs.ask(
            this,
            getString(R.string.count_title),
            message,
            getString(R.string.btn_agree),
            getString(R.string.btn_reject),
            onPositive = {
                val r = session.finishByCounting(ev.leadPoints)
                onGameOver(r)
            },
            onNegative = {
                toast(getString(R.string.count_rejected))
                resumeClock()
            },
            onDismiss = {
                resumeClock()
            },
        )
    }

    private fun askDraw() {
        pauseClock()
        Dialogs.ask(
            this,
            getString(R.string.confirm_title),
            getString(R.string.ask_draw),
            getString(R.string.btn_agree),
            getString(R.string.btn_reject),
            onPositive = { onGameOver(session.agreeDraw()) },
            onNegative = { resumeClock() },
            onDismiss = { resumeClock() },
        )
    }

    private fun askResign() {
        pauseClock()
        Dialogs.ask(
            this,
            getString(R.string.confirm_title),
            getString(R.string.ask_resign),
            getString(R.string.btn_agree),
            getString(R.string.btn_reject),
            onPositive = { onGameOver(session.resign(session.currentPlayer)) },
            onNegative = { resumeClock() },
            onDismiss = { resumeClock() },
        )
    }

    private fun askUndo() {
        if (!session.canUndo()) {
            toast(getString(R.string.undo_not_allowed))
            return
        }
        val doUndo = {
            val steps = if (session.phase == Phase.FINISHED) {
                // 因提子/自杀终局：悔掉最后两手，让上一手的一方重下
                session.undoSteps(2)
            } else {
                session.undoToMyTurn(session.currentPlayer)
            }
            if (steps == 0) {
                toast(getString(R.string.toast_nothing_to_undo))
            } else {
                estimateOn = false
                pendingMove = -1
                b.boardView.previewPoint = -1
                applyToBoard()
                clock?.switchTo(session.currentPlayer, System.currentTimeMillis())
                sounds.vibrate(true)
            }
        }
        pauseClock()
        if (confirmUndo) {
            Dialogs.ask(
                this,
                getString(R.string.confirm_title),
                getString(R.string.ask_undo),
                getString(R.string.btn_agree),
                getString(R.string.btn_reject),
                onPositive = { doUndo(); resumeClock() },
                onNegative = { resumeClock() },
                onDismiss = { resumeClock() },
            )
        } else {
            doUndo()
            resumeClock()
        }
    }

    // ---------- 复盘 ----------

    private fun enterReview() {
        if (session.moveCount == 0) {
            toast(getString(R.string.review_no_moves))
            return
        }
        reviewStep = session.moveCount
        b.actionBar.visibility = View.GONE
        b.reviewBar.visibility = View.VISIBLE
        b.boardView.interactive = false
        estimateOn = false
        showReviewStep()
    }

    private fun gotoReview(step: Int) {
        reviewStep = step.coerceIn(0, session.moveCount)
        showReviewStep()
    }

    private fun showReviewStep() {
        val board = session.boardAt(reviewStep)
        val numbers = if (showNumbers) session.stoneNumbersAt(reviewStep) else null
        b.boardView.setPosition(board, session.lastMoveAt(reviewStep), numbers, null, animate = false)
        b.reviewStep.text = if (reviewStep == 0) getString(R.string.review_start)
        else getString(R.string.review_step_format, reviewStep, session.moveCount)
        updateTexts()
    }

    private fun exitReview() {
        reviewStep = -1
        b.actionBar.visibility = View.VISIBLE
        b.reviewBar.visibility = View.GONE
        b.boardView.interactive = true
        applyToBoard()
    }

    // ---------- 编辑棋盘 ----------

    private fun enterEdit() {
        editing = true
        editBoard = session.initialBoard.copyOf()
        editColor = BLACK
        b.actionBar.visibility = View.GONE
        b.editBar.visibility = View.VISIBLE
        b.boardView.interactive = true
        estimateOn = false
        refreshEditBar()
        showEditBoard()
    }

    private fun refreshEditBar() {
        b.btnEditBlack.applySelected(editColor == BLACK)
        b.btnEditWhite.applySelected(editColor == WHITE)
    }

    private fun showEditBoard() {
        b.boardView.setPosition(editBoard, -1, null, null, animate = false)
        updateTexts()
    }

    private fun toggleEditStone(row: Int, col: Int) {
        val idx = session.geo.index(row, col)
        editBoard[idx] = if (editBoard[idx] == editColor) 0 else editColor
        showEditBoard()
        sounds.vibrate(true)
    }

    private fun exitEdit(apply: Boolean) {
        if (apply && editBoard.count { it != 0 } == 0) {
            toast(getString(R.string.edit_need_stones))
            return
        }
        if (apply && session.moveCount > 0 && session.phase == Phase.PLAYING) {
            Dialogs.ask(
                this,
                getString(R.string.edit_title),
                "用这个局面开新局吗？当前对局将被清空。",
                getString(R.string.btn_agree),
                getString(R.string.btn_reject),
                onPositive = { exitEditApply() },
            )
            return
        }
        if (apply) exitEditApply() else exitEditDiscard()
    }

    private fun exitEditDiscard() {
        editing = false
        b.actionBar.visibility = View.VISIBLE
        b.editBar.visibility = View.GONE
        applyToBoard()
    }

    private fun exitEditApply() {
        editing = false
        b.actionBar.visibility = View.VISIBLE
        b.editBar.visibility = View.GONE
        // 用编辑后的局面开新局：黑先、贴目取当前路数的默认值
        val cfg = NewGameConfig(
            size = session.size,
            komi = Scoring.komiForSize(session.size),
            handicap = 0,
            firstPlayer = BLACK,
            timed = clock != null,
            mainMinutes = lastConfig().mainMinutes,
            byoyomiSeconds = lastConfig().byoyomiSeconds,
            maxTimeouts = lastConfig().maxTimeouts,
        )
        session = GameSession(session.size, cfg.komi, 0, BLACK, editBoard)
        estimateOn = false
        reviewStep = -1
        b.boardView.setBoardSize(session.size)
        setupClock(cfg)
        applyToBoard()
    }

    // ---------- 棋谱 ----------

    private fun showRecordSheet() {
        Dialogs.sheet(
            this,
            getString(R.string.record_title),
            listOf(
                getString(R.string.btn_export_sgf) to { exportSgf() },
                getString(R.string.btn_export_muzei) to { exportMuzei() },
                getString(R.string.btn_export_image) to { exportImage() },
                getString(R.string.btn_import_record) to { importFromClipboard() },
                getString(R.string.btn_copy_sgf) to { copySgf() },
            ),
        )
    }

    private fun showMoreSheet() {
        Dialogs.sheet(
            this,
            getString(R.string.btn_more),
            listOf(
                getString(R.string.edit_title) to { enterEdit() },
                getString(R.string.settings_title) to { showSettingsSheet() },
                getString(R.string.rules_title) to {
                    Dialogs.info(
                        this,
                        getString(R.string.rules_title),
                        getString(R.string.rules_body) + "\n\n" + getString(R.string.rules_detail)
                    )
                },
            ),
        )
    }

    private fun showSettingsSheet() {
        val binding = com.variantqi.capturego.databinding.SheetSettingsBinding.inflate(layoutInflater)
        val dialog = com.google.android.material.bottomsheet.BottomSheetDialog(this)

        // 棋盘外观：跟随深浅色 + 4 套主题
        val entries = listOf<Pair<String, String>>(
            "" to "跟随深浅色",
        ) + BoardThemes.all.map { it.id to it.label }
        for ((id, label) in entries) {
            val btn = Dialogs.pill(this, label, primary = themePref == id)
            val lp = android.widget.LinearLayout.LayoutParams(
                android.widget.LinearLayout.LayoutParams.WRAP_CONTENT,
                android.widget.LinearLayout.LayoutParams.WRAP_CONTENT,
            )
            lp.marginEnd = dp(8)
            btn.layoutParams = lp
            btn.setOnClickListener {
                themePref = id
                refreshTheme()
                applyToBoard()
                dialog.dismiss()
                showSettingsSheet()
            }
            binding.themeRow.addView(btn)
        }

        binding.swCoord.isChecked = showCoord
        binding.swNumbers.isChecked = showNumbers
        binding.swSound.isChecked = soundOn
        binding.swVibrate.isChecked = vibrateOn
        binding.swConfirmMove.isChecked = confirmMove
        binding.swConfirmUndo.isChecked = confirmUndo

        binding.swCoord.setOnCheckedChangeListener { _, v -> showCoord = v; applyToBoard() }
        binding.swNumbers.setOnCheckedChangeListener { _, v -> showNumbers = v; applyToBoard() }
        binding.swSound.setOnCheckedChangeListener { _, v -> soundOn = v; sounds.soundEnabled = v }
        binding.swVibrate.setOnCheckedChangeListener { _, v -> vibrateOn = v; sounds.vibrateEnabled = v }
        binding.swConfirmMove.setOnCheckedChangeListener { _, v -> confirmMove = v }
        binding.swConfirmUndo.setOnCheckedChangeListener { _, v -> confirmUndo = v }

        dialog.setContentView(binding.root)
        dialog.show()
    }

    private fun exportSgf() {
        val text = Sgf.encode(session, today())
        Sharing.shareText(this, getString(R.string.export_share_title), "吃子围棋-${stamp()}.sgf", "application/x-go-sgf", text)
    }

    private fun exportMuzei() {
        val cfg = lastConfig()
        val tc = if (clock != null) MuzeiRecord.encodeTimeControl(cfg.mainMinutes, cfg.byoyomiSeconds, cfg.maxTimeouts) else null
        val text = MuzeiRecord.encode(session, tc)
        Sharing.shareText(this, getString(R.string.export_share_title), "吃子围棋-${stamp()}.json", "application/json", text)
    }

    private fun copySgf() {
        val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        cm.setPrimaryClip(ClipData.newPlainText("SGF", Sgf.encode(session, today())))
        toast(getString(R.string.toast_copied))
    }

    private fun exportImage() {
        val bitmap = Sharing.renderBoardImage(this, session, palette, showCoord, showNumbers || reviewStep >= 0, 1080)
        Sharing.shareBitmap(this, getString(R.string.share_image_title), "吃子围棋-${stamp()}.png", bitmap)
    }

    private fun importFromClipboard() {
        val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        val text = cm.primaryClip?.getItemAt(0)?.coerceToText(this)?.toString()
        if (text.isNullOrBlank()) {
            toast(getString(R.string.import_failed, "剪贴板为空"))
            return
        }
        applyImported(text)
    }

    private fun applyImported(text: String) {
        val record = when {
            Sgf.looksLikeSgf(text) -> Sgf.decode(text)
            MuzeiRecord.looksLikeMuzei(text) -> MuzeiRecord.decode(text)
            else -> null
        }
        if (record == null) {
            toast(getString(R.string.import_failed, "无法识别的棋谱格式"))
            return
        }
        when (val r = RecordReplayer.replay(record)) {
            is ReplayResult.Failed -> toast(r.message)
            is ReplayResult.Ok -> {
                session = r.session
                b.boardView.setBoardSize(session.size)
                estimateOn = false
                reviewStep = -1
                setupClock(lastConfig().copy(timed = false))
                toast(getString(R.string.import_done))
                enterReview()
            }
        }
    }

    // ---------- 小工具 ----------

    private fun dp(v: Int): Int = (resources.displayMetrics.density * v).toInt()

    private fun toast(text: String) {
        Toast.makeText(this, text, Toast.LENGTH_SHORT).show()
    }

    private fun today(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())

    private fun stamp(): String = SimpleDateFormat("yyyyMMdd-HHmm", Locale.US).format(Date())
}

/** 目数/点数的显示：整数不带小数点，其余最多两位 */
fun formatPoints(v: Double): String {
    if (v == v.toLong().toDouble()) return v.toLong().toString()
    return String.format("%.2f", v).trimEnd('0').trimEnd('.')
}
