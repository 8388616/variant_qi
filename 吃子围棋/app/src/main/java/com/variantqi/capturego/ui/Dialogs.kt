package com.variantqi.capturego.ui

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.view.LayoutInflater
import android.view.View
import android.widget.LinearLayout
import android.widget.SeekBar
import androidx.appcompat.app.AlertDialog
import androidx.core.content.ContextCompat
import com.google.android.material.bottomsheet.BottomSheetDialog
import com.google.android.material.button.MaterialButton
import com.variantqi.capturego.R
import com.variantqi.capturego.databinding.DialogMessageBinding
import com.variantqi.capturego.databinding.DialogNewGameBinding
import com.variantqi.capturego.databinding.SheetActionsBinding
import com.variantqi.capturego.game.BLACK
import com.variantqi.capturego.game.Scoring
import com.variantqi.capturego.game.WHITE
import com.variantqi.capturego.game.formatZi

/** 新局设置 */
data class NewGameConfig(
    val size: Int,
    val komi: Double,
    val handicap: Int,
    val firstPlayer: Int,
    val timed: Boolean,
    val mainMinutes: Int,
    val byoyomiSeconds: Int,
    val maxTimeouts: Int,
)

object Dialogs {

    /** 「申请 / 请对方确认」弹窗 */
    fun ask(
        context: Context,
        title: String,
        message: String,
        positiveText: String,
        negativeText: String,
        onPositive: () -> Unit,
        onNegative: (() -> Unit)? = null,
        onDismiss: (() -> Unit)? = null,
    ): AlertDialog {
        val binding = DialogMessageBinding.inflate(LayoutInflater.from(context))
        val dialog = AlertDialog.Builder(context)
            .setView(binding.root)
            .setCancelable(false)
            .create()
        dialog.window?.setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
        binding.dialogTitle.text = title
        binding.dialogMessage.text = message
        binding.dialogPositive.text = positiveText
        binding.dialogNegative.text = negativeText
        if (negativeText.isEmpty()) binding.dialogNegative.visibility = View.GONE
        binding.dialogPositive.setOnClickListener {
            dialog.dismiss()
            onPositive()
        }
        binding.dialogNegative.setOnClickListener {
            dialog.dismiss()
            if (onNegative != null) onNegative() else onDismiss?.invoke()
        }
        dialog.setOnCancelListener { onDismiss?.invoke() }
        dialog.show()
        return dialog
    }

    /** 只有一个按钮的提示 */
    fun info(context: Context, title: String, message: String, button: String = "知道了") {
        ask(context, title, message, button, "", onPositive = {}, onNegative = {}, onDismiss = {})
    }

    /** 底部弹层：标题 + 一串按钮 */
    fun sheet(context: Context, title: String, items: List<Pair<String, () -> Unit>>) {
        val binding = SheetActionsBinding.inflate(LayoutInflater.from(context))
        val dialog = BottomSheetDialog(context)
        binding.sheetTitle.text = title
        for ((label, action) in items) {
            val btn = pill(context, label, primary = false)
            val lp = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            )
            lp.bottomMargin = (context.resources.displayMetrics.density * 8).toInt()
            btn.layoutParams = lp
            btn.setOnClickListener {
                dialog.dismiss()
                action()
            }
            binding.sheetButtons.addView(btn)
        }
        dialog.setContentView(binding.root)
        dialog.show()
    }

    fun pill(context: Context, label: String, primary: Boolean): MaterialButton {
        val btn = LayoutInflater.from(context)
            .inflate(R.layout.item_pill_button, null, false) as MaterialButton
        btn.text = label
        btn.applySelected(primary)
        return btn
    }

    /** 新局设置弹窗 */
    fun newGame(
        context: Context,
        initial: NewGameConfig,
        onStart: (NewGameConfig) -> Unit,
    ) {
        val binding = DialogNewGameBinding.inflate(LayoutInflater.from(context))
        val dialog = AlertDialog.Builder(context)
            .setView(binding.root)
            .setCancelable(true)
            .create()
        dialog.window?.setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))

        var size = initial.size.coerceIn(7, 21)
        var komi = initial.komi
        var komiTouched = false
        var handicap = initial.handicap.coerceIn(0, 9)
        var firstPlayer = initial.firstPlayer
        var timed = initial.timed
        var mainMinutes = initial.mainMinutes.coerceAtLeast(1)
        var byoyomi = initial.byoyomiSeconds.coerceAtLeast(5)
        var maxTimeouts = initial.maxTimeouts.coerceAtLeast(0)

        fun fmtKomi(v: Double) = formatZi(v)

        fun render() {
            binding.sizeValue.text = "$size 路"
            binding.sizeSeek.progress = size - 7
            binding.sizeHint.text = if (size <= 9) "小路数适合快速对局" else if (size >= 17) "标准大棋盘" else "中等棋盘"

            binding.komiValue.text = fmtKomi(komi) + " 子"
            binding.komiHint.text = context.getString(
                R.string.komi_label, formatZi(komi), formatZi(komi * 2)
            )

            binding.handicapValue.text = if (handicap == 0) "—" else "$handicap 子"

            binding.firstBlack.applySelected(firstPlayer == BLACK)
            binding.firstWhite.applySelected(firstPlayer == WHITE)
            binding.firstRandom.applySelected(firstPlayer == 0)

            binding.timeUnlimited.applySelected(!timed)
            binding.timeTimed.applySelected(timed)
            binding.timeDetail.visibility = if (timed) View.VISIBLE else View.GONE
            binding.mainValue.text = "$mainMinutes 分"
            binding.byoValue.text = "$byoyomi 秒"
            binding.tocValue.text = "$maxTimeouts 次"

            // 让子棋：白先、贴目 0
            if (handicap >= 2) {
                binding.handicapHint.text = "让子棋白先、贴目为 0"
            } else {
                binding.handicapHint.text = context.getString(R.string.handicap_hint)
            }
        }

        binding.sizeSeek.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(seekBar: SeekBar?, progress: Int, fromUser: Boolean) {
                size = progress + 7
                if (!komiTouched) komi = Scoring.komiForSize(size)
                render()
            }

            override fun onStartTrackingTouch(seekBar: SeekBar?) = Unit
            override fun onStopTrackingTouch(seekBar: SeekBar?) = Unit
        })
        binding.sizeMinus.setOnClickListener { size = (size - 1).coerceAtLeast(7); if (!komiTouched) komi = Scoring.komiForSize(size); render() }
        binding.sizePlus.setOnClickListener { size = (size + 1).coerceAtMost(21); if (!komiTouched) komi = Scoring.komiForSize(size); render() }

        binding.komiMinus.setOnClickListener { komi = (komi - 0.25).coerceAtLeast(0.0); komiTouched = true; render() }
        binding.komiPlus.setOnClickListener { komi = (komi + 0.25).coerceAtMost(12.0); komiTouched = true; render() }

        binding.handicapMinus.setOnClickListener { handicap = (handicap - 1).coerceAtLeast(0); render() }
        binding.handicapPlus.setOnClickListener { handicap = (handicap + 1).coerceAtMost(9); render() }

        binding.firstBlack.setOnClickListener { firstPlayer = BLACK; render() }
        binding.firstWhite.setOnClickListener { firstPlayer = WHITE; render() }
        binding.firstRandom.setOnClickListener { firstPlayer = 0; render() }

        binding.timeUnlimited.setOnClickListener { timed = false; render() }
        binding.timeTimed.setOnClickListener { timed = true; render() }

        binding.mainMinus.setOnClickListener { mainMinutes = (mainMinutes - 5).coerceAtLeast(1); render() }
        binding.mainPlus.setOnClickListener { mainMinutes = (mainMinutes + 5).coerceAtMost(180); render() }
        binding.byoMinus.setOnClickListener { byoyomi = (byoyomi - 5).coerceAtLeast(5); render() }
        binding.byoPlus.setOnClickListener { byoyomi = (byoyomi + 5).coerceAtMost(120); render() }
        binding.tocMinus.setOnClickListener { maxTimeouts = (maxTimeouts - 1).coerceAtLeast(0); render() }
        binding.tocPlus.setOnClickListener { maxTimeouts = (maxTimeouts + 1).coerceAtMost(10); render() }

        binding.btnCancel.setOnClickListener { dialog.dismiss() }
        binding.btnStart.setOnClickListener {
            val hp = handicap
            val fp = when {
                hp >= 2 -> WHITE
                firstPlayer == 0 -> if (kotlin.random.Random.nextBoolean()) BLACK else WHITE
                else -> firstPlayer
            }
            dialog.dismiss()
            onStart(
                NewGameConfig(
                    size = size,
                    komi = if (hp >= 2) 0.0 else komi,
                    handicap = hp,
                    firstPlayer = fp,
                    timed = timed,
                    mainMinutes = mainMinutes,
                    byoyomiSeconds = byoyomi,
                    maxTimeouts = maxTimeouts,
                )
            )
        }
        render()
        dialog.show()
    }
}

/** 分段按钮的选中/未选中外观（style 不能在运行时改，用染色实现） */
fun MaterialButton.applySelected(selected: Boolean) {
    val tint = if (selected) R.color.coral else R.color.cream_sunken
    val textColor = if (selected) android.graphics.Color.WHITE else ContextCompat.getColor(context, R.color.ink)
    backgroundTintList = ColorStateList.valueOf(ContextCompat.getColor(context, tint))
    setTextColor(textColor)
}
