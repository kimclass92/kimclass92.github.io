#!/usr/bin/env python3
"""김교실 돌림판 룰렛·타이머용 짧은 WAV 효과음 생성기.

외부 파일 없이 HTML 안에 data:audio/wav;base64 로 내장하기 위해
16 kHz · 16-bit · 모노 PCM WAV 4종을 순수 수식으로 합성한다.

  tick  : 룰렛 칸 경계를 지날 때의 짧고 또렷한 나무/플라스틱 클릭 (45 ms)
  clack : 룰렛이 멈추는 순간의 묵직한 '딱!' (110 ms)
  chime : 룰렛 당첨 차임벨 — 도-미-솔-높은도 4음 아르페지오 (1.5 s)
  bell  : 타이머 종료 종소리 — 880 Hz 3연타 (1.7 s)
  ding  : 오늘의 교실 칠판 일과 완료 체크 — 짧고 맑은 '딩!' 2음 (0.145 s, 약 4.7 KB)

사용법: python3 scripts/gen_ui_audio.py [출력폴더]
"""
import base64
import io
import math
import sys
import wave
from pathlib import Path

import numpy as np

SR = 16000
OUT_DIR = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "assets" / "audio"


def _t(dur_s: float) -> np.ndarray:
    n = int(round(SR * dur_s))
    return np.arange(n, dtype=np.float64) / SR


def _fade_edges(x: np.ndarray, fade_in_s: float = 0.0004, fade_out_s: float = 0.003) -> np.ndarray:
    n = len(x)
    ni = max(2, min(n // 2, int(round(SR * fade_in_s))))
    no = max(2, min(n // 2, int(round(SR * fade_out_s))))
    y = x.copy()
    y[:ni] *= np.linspace(0.0, 1.0, ni)
    y[-no:] *= np.linspace(1.0, 0.0, no)
    return y


def _normalize(x: np.ndarray, peak_db: float) -> np.ndarray:
    peak = np.max(np.abs(x))
    if peak <= 0:
        return x
    target = 10.0 ** (peak_db / 20.0)
    return x * (target / peak)


def _exp_sweep(f_start: float, f_end: float, tau: float, t: np.ndarray) -> np.ndarray:
    """지수적으로 f_start → f_end 로 떨어지는 위상(라디안)."""
    dt = 1.0 / SR
    f = f_end + (f_start - f_end) * np.exp(-t / tau)
    phase = np.cumsum(f) * dt
    return 2.0 * np.pi * phase


def _highpass_noise(n: int, rng: np.random.Generator) -> np.ndarray:
    raw = rng.standard_normal(n)
    hp = np.empty(n)
    hp[0] = raw[0]
    hp[1:] = raw[1:] - raw[:-1]
    return hp / (np.max(np.abs(hp)) + 1e-12)


def make_tick() -> np.ndarray:
    rng = np.random.default_rng(20261225)
    dur = 0.045
    t = _t(dur)
    ph = _exp_sweep(1800.0, 750.0, 0.009, t)

    # 몸통: 빠르게 떨어지는 사인음 + 살짝 얹은 2.3배 배음
    body_env = np.exp(-t / 0.0105) * (1.0 - np.exp(-t / 0.00035))
    body = 0.85 * np.sin(ph) * body_env
    body2 = 0.28 * np.sin(2.3 * ph) * np.exp(-t / 0.0055) * (1.0 - np.exp(-t / 0.0003))

    # 어택 노이즈: 나무/플라스틱이 부딪히는 짧은 '톡'
    noise = _highpass_noise(len(t), rng) * np.exp(-t / 0.0016)
    noise *= (1.0 - np.exp(-t / 0.00015))

    x = body + body2 + 0.55 * noise
    x = _normalize(x, -1.0)
    return _fade_edges(x, 0.0003, 0.004)


def make_clack() -> np.ndarray:
    rng = np.random.default_rng(20261226)
    dur = 0.110
    t = _t(dur)
    ph = _exp_sweep(1300.0, 380.0, 0.020, t)

    body_env = np.exp(-t / 0.027) * (1.0 - np.exp(-t / 0.0005))
    body = 0.80 * np.sin(ph) * body_env
    body2 = 0.30 * np.sin(2.4 * ph) * np.exp(-t / 0.012) * (1.0 - np.exp(-t / 0.0004))

    # 묵직한 저역 울림
    thump = 0.60 * np.sin(2.0 * np.pi * 170.0 * t) * np.exp(-t / 0.038) * (1.0 - np.exp(-t / 0.001))

    noise = _highpass_noise(len(t), rng) * np.exp(-t / 0.0028) * (1.0 - np.exp(-t / 0.0002))

    x = body + body2 + thump + 0.55 * noise
    x = _normalize(x, -1.0)
    return _fade_edges(x, 0.0004, 0.008)


def _bell_note(t: np.ndarray, freq: float, tau: float, partials) -> np.ndarray:
    out = np.zeros_like(t)
    for ratio, amp, dmul in partials:
        # 살짝 비조화 배음으로 종·차임벨 느낌
        w = 2.0 * np.pi * freq * ratio * t
        env = np.exp(-t / (tau * dmul)) * (1.0 - np.exp(-t / (0.0012 if ratio > 1.5 else 0.0022)))
        out += amp * np.sin(w) * env
    return out


def make_chime() -> np.ndarray:
    dur = 1.5
    t = _t(dur)
    x = np.zeros_like(t)

    notes = [(523.25, 0.00, 0.26), (659.26, 0.105, 0.26), (783.99, 0.210, 0.28), (1046.50, 0.315, 0.50)]
    partials = [
        (1.00, 0.50, 1.00),
        (2.00, 0.22, 0.72),
        (3.01, 0.10, 0.52),
        (4.15, 0.055, 0.38),
        (5.40, 0.030, 0.28),
    ]
    for f, start, tau in notes:
        s = int(round(start * SR))
        tt = t[: len(t) - s]
        note = _bell_note(tt, f, tau, partials)
        x[s:] += note

    # 아주 옅은 공간감(짧은 다중 반향)으로 풍성하게
    for delay_s, gain in ((0.045, 0.16), (0.090, 0.08)):
        d = int(round(delay_s * SR))
        x[d:] += gain * x[:-d].copy()

    x = _normalize(x, -2.0)
    return _fade_edges(x, 0.001, 0.035)


def make_bell() -> np.ndarray:
    dur = 1.7
    t = _t(dur)
    x = np.zeros_like(t)

    partials = [
        (1.00, 0.46, 1.00),
        (2.00, 0.17, 0.72),
        (2.76, 0.11, 0.55),
        (4.07, 0.06, 0.40),
        (5.43, 0.032, 0.30),
    ]
    for start in (0.0, 0.48, 0.96):
        s = int(round(start * SR))
        tt = t[: len(t) - s]
        x[s:] += _bell_note(tt, 880.0, 0.36, partials)

    x = _normalize(x, -1.5)
    return _fade_edges(x, 0.001, 0.040)


def make_ding() -> np.ndarray:
    """일과 완료 체크용 짧고 맑은 '딩!' — 짧은 길이 안에 두 음을 살짝 겹쳐 반짝이게."""
    dur = 0.145
    t = _t(dur)
    x = np.zeros_like(t)
    partials = [
        (1.00, 0.52, 1.00),
        (2.00, 0.22, 0.70),
        (3.01, 0.10, 0.50),
        (4.16, 0.045, 0.36),
    ]
    # 첫 타격: 밝은 도(C6), 조금 늦게 높은 솔(G6)을 옅게 얹어 '딩-' 하는 반짝임
    x += _bell_note(t, 1046.50, 0.050, partials)
    s = int(round(0.050 * SR))
    x[s:] += 0.55 * _bell_note(t[: len(t) - s], 1567.98, 0.032, partials)
    x = _normalize(x, -2.0)
    return _fade_edges(x, 0.0008, 0.030)


def to_wav_bytes(samples: np.ndarray) -> bytes:
    pcm = np.clip(samples, -1.0, 1.0)
    pcm16 = np.round(pcm * 32767.0).astype("<i2")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm16.tobytes())
    return buf.getvalue()


SOUNDS = {
    "tick": make_tick,
    "clack": make_clack,
    "chime": make_chime,
    "bell": make_bell,
    "ding": make_ding,
}


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for name, fn in SOUNDS.items():
        samples = fn()
        wav = to_wav_bytes(samples)
        (OUT_DIR / f"{name}.wav").write_bytes(wav)
        b64 = base64.b64encode(wav).decode("ascii")
        (OUT_DIR / f"{name}.b64").write_text(b64, encoding="ascii")
        peak_db = 20 * math.log10(max(1e-9, float(np.max(np.abs(samples)))))
        print(f"{name:6s} {len(samples)/SR*1000:7.1f} ms  wav {len(wav)/1024:6.2f} KB  b64 {len(b64)/1024:6.2f} KB  peak {peak_db:5.2f} dBFS")


if __name__ == "__main__":
    main()
