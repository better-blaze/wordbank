// =============================================
// sound.js — 대시보드 효과음
// 소리 파일 없이 브라우저가 직접 소리를 만듭니다 (Web Audio).
// 크기를 바꾸고 싶으면 VOLUME만 고치면 됩니다. (0 = 소리 없음, 1 = 최대)
// =============================================

const VOLUME = 0.8;

// ── 음 하나 내기: 빠르게 커졌다가 서서히 사라짐 ──
function tone(ctx, out, { at, freq, endFreq = freq, length, volume, type = 'sine' }) {
  const osc  = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, at);
  osc.frequency.exponentialRampToValueAtTime(endFreq, at + length);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(gain).connect(out);
  osc.start(at);
  osc.stop(at + length + 0.02);
}

// ── 폭죽 터지는 '펑' 소리: 잡음을 점점 어둡고 작게 ──
function boom(ctx, out, at, volume) {
  const length = 0.9;
  const buffer = ctx.createBuffer(1, ctx.sampleRate * length, ctx.sampleRate);
  const data   = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

  const noise  = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const gain   = ctx.createGain();
  noise.buffer = buffer;
  filter.type  = 'lowpass';
  filter.frequency.setValueAtTime(5000, at);
  filter.frequency.exponentialRampToValueAtTime(250, at + length);
  gain.gain.setValueAtTime(volume, at);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  noise.connect(filter).connect(gain).connect(out);
  noise.start(at);
  tone(ctx, out, { at, freq: 130, endFreq: 45, length: 0.45, volume }); // 묵직한 울림
}

// ── 효과음 4가지 (at: 시작 시각) ──
export const SOUNDS = {
  // 슈퍼카드가 부딪힐 때: 쇠가 부딪히는 '팅'
  hit(ctx, out, at) {
    [[2100, 0.30, 0.7], [3370, 0.16, 0.45], [5250, 0.09, 0.25]].forEach(([freq, volume, length]) =>
      tone(ctx, out, { at, freq, length, volume }));
    tone(ctx, out, { at, freq: 420, endFreq: 160, length: 0.08, volume: 0.3, type: 'triangle' });
  },

  // 솔로카드 성공: 도-미-솔-도! 밝게 올라가는 소리
  success(ctx, out, at) {
    [523, 659, 784, 1047].forEach((freq, i) =>
      tone(ctx, out, { at: at + i * 0.11, freq, length: 0.28, volume: 0.24, type: 'triangle' }));
    [784, 1047, 1319, 1568].forEach(freq =>
      tone(ctx, out, { at: at + 0.5, freq, length: 0.9, volume: 0.14, type: 'triangle' }));
  },

  // 솔로카드 실패: 힘없이 내려가는 '뿌- 뿌- 뿌- 뿌우우'
  fail(ctx, out, at) {
    const filter = ctx.createBiquadFilter(); // 날카로운 소리를 깎아 나팔처럼 만듦
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    filter.connect(out);
    [[392, 370, 0.36], [370, 349, 0.36], [349, 330, 0.36], [330, 220, 1.3]].forEach(([freq, endFreq, length], i) =>
      tone(ctx, filter, { at: at + i * 0.38, freq, endFreq, length, volume: 0.4, type: 'sawtooth' }));
  },

  // 최종 순위: 휘이익- 펑! 펑! 펑! 하는 축포와 팡파르
  finale(ctx, out, at) {
    tone(ctx, out, { at, freq: 500, endFreq: 2400, length: 0.5, volume: 0.1 });
    [[0.5, 0.4], [0.95, 0.3], [1.3, 0.35], [2.0, 0.4]].forEach(([delay, volume]) => boom(ctx, out, at + delay, volume));
    [[523, 0.6, 0.16], [523, 0.78, 0.16], [523, 0.96, 0.16], [784, 1.14, 0.45], [659, 1.6, 0.25], [784, 1.85, 0.2]].forEach(
      ([freq, delay, length]) => tone(ctx, out, { at: at + delay, freq, length, volume: 0.18, type: 'triangle' }));
    [523, 784, 1047, 1319].forEach(freq =>
      tone(ctx, out, { at: at + 2.05, freq, length: 1.3, volume: 0.13, type: 'triangle' }));
  }
};

let audio = null;
let output = null;

function getAudio() {
  if (!audio) {
    audio  = new AudioContext();
    output = audio.createGain();
    output.gain.value = VOLUME;
    output.connect(audio.destination);
  }
  return audio;
}

// 브라우저는 화면을 한 번이라도 누른 뒤에만 소리를 허용함 → 처음 누를 때 미리 켜 둠
export function prepareSound() {
  const unlock = () => { getAudio().resume().catch(console.error); };
  document.addEventListener('pointerdown', unlock);
  document.addEventListener('keydown', unlock);
}

export async function playSound(name) {
  try {
    const ctx     = getAudio();
    const askedAt = performance.now();
    if (ctx.state !== 'running') await ctx.resume();
    if (performance.now() - askedAt > 500) return; // 한참 뒤에야 허용되면 엉뚱한 때 소리가 나므로 그만둠
    SOUNDS[name](ctx, output, ctx.currentTime + 0.01);
  } catch (error) {
    console.error('[효과음 오류]', error); // 소리가 안 나도 게임은 계속됨
  }
}
