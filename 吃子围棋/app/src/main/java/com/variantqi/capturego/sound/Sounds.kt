package com.variantqi.capturego.sound

import android.content.Context
import android.media.AudioAttributes
import android.media.SoundPool
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import com.variantqi.capturego.R

/** 音效与震动；两个开关都由设置控制 */
class Sounds(private val context: Context) {

    enum class Cue { STONE, CAPTURE, END, TICK }

    var soundEnabled: Boolean = true
    var vibrateEnabled: Boolean = true

    private val pool: SoundPool = SoundPool.Builder()
        .setMaxStreams(4)
        .setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_GAME)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
        )
        .build()

    private val ids = HashMap<Cue, Int>()

    private val vibrator: Vibrator? by lazy {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val manager = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
            manager?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }
    }

    init {
        ids[Cue.STONE] = pool.load(context, R.raw.stone, 1)
        ids[Cue.CAPTURE] = pool.load(context, R.raw.capture, 1)
        ids[Cue.END] = pool.load(context, R.raw.end, 1)
        ids[Cue.TICK] = pool.load(context, R.raw.tick, 1)
    }

    fun play(cue: Cue, volume: Float = 1f) {
        if (!soundEnabled) return
        val id = ids[cue] ?: return
        pool.play(id, volume, volume, 1, 0, 1f)
    }

    fun vibrate(short: Boolean = true) {
        if (!vibrateEnabled) return
        val v = vibrator ?: return
        if (!v.hasVibrator()) return
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                v.vibrate(
                    VibrationEffect.createPredefined(
                        if (short) VibrationEffect.EFFECT_CLICK else VibrationEffect.EFFECT_HEAVY_CLICK
                    )
                )
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                v.vibrate(VibrationEffect.createOneShot(if (short) 12L else 28L, 90))
            } else {
                @Suppress("DEPRECATION")
                v.vibrate(if (short) 12L else 28L)
            }
        }
    }

    fun release() {
        pool.release()
    }
}
