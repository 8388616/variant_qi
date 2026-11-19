# -*- coding: utf-8 -*-
"""合成吃子围棋用的短音效（16bit 单声道 22050Hz WAV），不依赖任何第三方素材。

用法：python tools/make_sounds.py
输出：app/src/main/res/raw/{stone,capture,end,tick}.wav
"""
import math
import os
import random
import struct
import wave

SR = 22050
OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app", "src", "main", "res", "raw")


def write_wav(name, samples):
    """soft-limit + 归一化后写出 16bit PCM"""
    peak = max(1e-9, max(abs(s) for s in samples))
    gain = 0.82 / peak
    data = bytearray()
    for s in samples:
        # 软削波，避免爆音
        v = math.tanh(s * gain)
        data += struct.pack("<h", int(max(-1.0, min(1.0, v)) * 32000))
    path = os.path.join(OUT_DIR, name)
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(bytes(data))
    print("wrote %s (%d bytes)" % (path, len(data)))


def stone_click(dur=0.10, seed=7, base=470.0, bright=1.0, level=1.0):
    """棋子落在木盘上的「嗒」：极短噪声起振 + 几个快速衰减的共振峰"""
    rng = random.Random(seed)
    n = int(dur * SR)
    out = []
    for i in range(n):
        t = i / SR
        body = math.exp(-t * 62)
        transient = (rng.random() * 2 - 1) * math.exp(-t * 520)
        tone = (
            math.sin(2 * math.pi * base * t) * 0.50
            + math.sin(2 * math.pi * base * 2.52 * t) * 0.30 * bright
            + math.sin(2 * math.pi * base * 5.1 * t) * 0.16 * bright
        )
        out.append((tone * body * 0.85 + transient * 0.40) * level)
    return out


def capture_sound():
    """提子：两声清脆的连击，音高略高"""
    a = stone_click(dur=0.09, seed=11, base=610.0, bright=1.15)
    gap = [0.0] * int(0.045 * SR)
    b = stone_click(dur=0.12, seed=23, base=760.0, bright=1.2, level=0.85)
    return a + gap + b


def bell(freq, t, decay=3.2):
    return (
        math.sin(2 * math.pi * freq * t) * 0.62
        + math.sin(2 * math.pi * freq * 2.01 * t) * 0.24
        + math.sin(2 * math.pi * freq * 3.03 * t) * 0.10
    ) * math.exp(-t * decay)


def end_sound():
    """终局：两声柔和的上行铃声"""
    dur = 0.95
    n = int(dur * SR)
    out = []
    for i in range(n):
        t = i / SR
        v = 0.0
        if t >= 0.0:
            v += bell(523.25, t) * 0.55            # C5
        if t >= 0.16:
            v += bell(659.25, t - 0.16) * 0.55     # E5
        if t >= 0.32:
            v += bell(783.99, t - 0.32) * 0.45     # G5
        # 轻微整体淡出，避免尾部截断声
        fade = min(1.0, (dur - t) / 0.08)
        out.append(v * fade)
    return out


def tick_sound():
    """读秒提示：极短的轻点"""
    n = int(0.05 * SR)
    out = []
    for i in range(n):
        t = i / SR
        env = math.exp(-t * 90)
        v = math.sin(2 * math.pi * 1320 * t) * 0.7 + math.sin(2 * math.pi * 2640 * t) * 0.2
        out.append(v * env * 0.55)
    return out


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    write_wav("stone.wav", stone_click())
    write_wav("capture.wav", capture_sound())
    write_wav("end.wav", end_sound())
    write_wav("tick.wav", tick_sound())


if __name__ == "__main__":
    main()
