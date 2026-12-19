// ─── WhatsApp & Gemini Audio Transcoder (ffmpeg-static powered) ────────────────
// Converts any browser MediaRecorder WebM/Opus or Gemini TTS WAV buffer into
// genuine WhatsApp mobile-compatible OGG/Opus PTT voice notes (OggS + libopus),
// and converts inbound WhatsApp audio into clean 16kHz PCM WAV for Gemini STT.

const { spawn } = require('child_process');

let ffmpegPath = 'ffmpeg';
try {
  const staticPath = require('ffmpeg-static');
  if (staticPath) ffmpegPath = staticPath;
} catch (_) {}

const MAX_CONCURRENT_FFMPEG = Math.max(1, Math.min(6, Number(process.env.MAX_CONCURRENT_FFMPEG) || 4));
let activeFfmpegCount = 0;
const ffmpegWaitQueue = [];

function acquireFfmpegSlot() {
  if (activeFfmpegCount < MAX_CONCURRENT_FFMPEG) {
    activeFfmpegCount += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    ffmpegWaitQueue.push(resolve);
  });
}

function releaseFfmpegSlot() {
  if (ffmpegWaitQueue.length > 0) {
    const next = ffmpegWaitQueue.shift();
    if (typeof next === 'function') next();
  } else {
    activeFfmpegCount = Math.max(0, activeFfmpegCount - 1);
  }
}

async function runFfmpeg(inputBuffer, args, timeoutMs = 25000) {
  if (!inputBuffer || !Buffer.isBuffer(inputBuffer) || inputBuffer.length === 0) {
    return null;
  }
  await acquireFfmpegSlot();
  try {
    return await new Promise((resolve) => {
      let settled = false;
      const chunks = [];
      const errChunks = [];
      let proc;
      try {
        proc = spawn(ffmpegPath, args, { windowsHide: true });
      } catch (_) {
        return resolve(null);
      }

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try { proc.kill('SIGKILL'); } catch (_) {}
          resolve(null);
        }
      }, timeoutMs);
      if (timer.unref) timer.unref();

      proc.stdout.on('data', d => chunks.push(d));
      proc.stderr.on('data', d => errChunks.push(d));
      proc.on('error', () => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          resolve(null);
        }
      });
      proc.on('close', (code) => {
        clearTimeout(timer);
        if (settled) return;
        settled = true;
        const outBuf = Buffer.concat(chunks);
        if (code === 0 && outBuf.length > 16) {
          resolve(outBuf);
        } else {
          if (errChunks.length) {
            console.warn('[audio-transcoder] ffmpeg exit', code, Buffer.concat(errChunks).toString('utf8').slice(0, 140));
          }
          resolve(null);
        }
      });

      try {
        proc.stdin.on('error', () => {});
        proc.stdin.end(inputBuffer);
      } catch (_) {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          resolve(null);
        }
      }
    });
  } finally {
    releaseFfmpegSlot();
  }
}

/**
 * Converts WebM/WAV/MP3/M4A into WhatsApp Mobile-compatible OGG/Opus Voice Note.
 */
async function transcodeToWhatsAppOggOpus(inputBuffer, inputMime = '') {
  let buf = Buffer.isBuffer(inputBuffer) ? inputBuffer : Buffer.from(inputBuffer || '');
  const isOggMagic = buf.length > 4 && buf.slice(0, 4).toString('ascii') === 'OggS';
  if (isOggMagic) {
    return { buffer: buf, mimeType: 'audio/ogg; codecs=opus', ptt: true, transcoded: false };
  }

  const isRiffMagic = buf.length > 4 && buf.slice(0, 4).toString('ascii') === 'RIFF';
  if (!isRiffMagic && !isOggMagic && /(l16|pcm|raw)/i.test(inputMime || '') && buf.length > 0) {
    const rateMatch = String(inputMime || '').match(/rate=(\d+)/i);
    const sampleRate = rateMatch ? parseInt(rateMatch[1], 10) : 24000;
    const wavHeader = Buffer.alloc(44);
    wavHeader.write('RIFF', 0);
    wavHeader.writeUInt32LE(36 + buf.length, 4);
    wavHeader.write('WAVE', 8);
    wavHeader.write('fmt ', 12);
    wavHeader.writeUInt32LE(16, 16);
    wavHeader.writeUInt16LE(1, 20);
    wavHeader.writeUInt16LE(1, 22);
    wavHeader.writeUInt32LE(sampleRate, 24);
    wavHeader.writeUInt32LE(sampleRate * 2, 28);
    wavHeader.writeUInt16LE(2, 32);
    wavHeader.writeUInt16LE(16, 34);
    wavHeader.write('data', 36);
    wavHeader.writeUInt32LE(buf.length, 40);
    buf = Buffer.concat([wavHeader, buf]);
  }

  const studioFilter = 'highpass=f=75,equalizer=f=220:t=q:w=1.2:g=1.5,equalizer=f=3200:t=q:w=1.2:g=1.2,acompressor=threshold=-18dB:ratio=2.5:attack=15:release=120:makeup=2,alimiter=limit=0.95';
  let outBuf = await runFfmpeg(buf, [
    '-hide_banner',
    '-loglevel', 'error',
    '-fflags', '+genpts',
    '-i', 'pipe:0',
    '-vn',
    '-threads', '2',
    '-af', studioFilter,
    '-c:a', 'libopus',
    '-compression_level', '4',
    '-b:a', '48k',
    '-ar', '48000',
    '-ac', '1',
    '-application', 'audio',
    '-f', 'ogg',
    'pipe:1'
  ]);

  if (!outBuf || outBuf.length <= 4 || outBuf.slice(0, 4).toString('ascii') !== 'OggS') {
    outBuf = await runFfmpeg(buf, [
      '-hide_banner',
      '-loglevel', 'error',
      '-fflags', '+genpts',
      '-i', 'pipe:0',
      '-vn',
      '-threads', '2',
      '-c:a', 'libopus',
      '-compression_level', '4',
      '-b:a', '48k',
      '-ar', '48000',
      '-ac', '1',
      '-application', 'audio',
      '-f', 'ogg',
      'pipe:1'
    ]);
  }

  if (outBuf && outBuf.length > 4 && outBuf.slice(0, 4).toString('ascii') === 'OggS') {
    return { buffer: outBuf, mimeType: 'audio/ogg; codecs=opus', ptt: true, transcoded: true };
  }

  // Fallback to clean MP3 when WebM/WAV -> Opus fails (WhatsApp rejects raw audio/webm)
  if (/(webm|wav|matroska)/i.test(inputMime || '')) {
    const mp3Buf = await runFfmpeg(buf, [
      '-hide_banner',
      '-loglevel', 'error',
      '-fflags', '+genpts',
      '-i', 'pipe:0',
      '-vn',
      '-threads', '1',
      '-c:a', 'libmp3lame',
      '-b:a', '64k',
      '-ar', '44100',
      '-ac', '1',
      '-f', 'mp3',
      'pipe:1'
    ]);
    if (mp3Buf && mp3Buf.length > 64) {
      return { buffer: mp3Buf, mimeType: 'audio/mpeg', ptt: false, transcoded: true };
    }
  }

  return {
    buffer: buf,
    mimeType: inputMime || 'audio/mp4',
    ptt: false,
    transcoded: false
  };
}

/**
 * Converts inbound WhatsApp OGG/Opus or WebM voice notes into clean 16kHz Mono PCM WAV
 * for 100% compatibility across all Gemini multimodal models.
 */
async function transcodeToGeminiWav16k(inputBuffer) {
  const buf = Buffer.isBuffer(inputBuffer) ? inputBuffer : Buffer.from(inputBuffer || '');
  const outBuf = await runFfmpeg(buf, [
    '-hide_banner',
    '-loglevel', 'error',
    '-i', 'pipe:0',
    '-vn',
    '-acodec', 'pcm_s16le',
    '-ar', '16000',
    '-ac', '1',
    '-f', 'wav',
    'pipe:1'
  ]);
  if (outBuf && outBuf.length > 44 && outBuf.slice(0, 4).toString('ascii') === 'RIFF') {
    return outBuf;
  }
  return null;
}

function splitMjpegFrames(mjpegBuffer, maxFrames = 3) {
  if (!Buffer.isBuffer(mjpegBuffer) || mjpegBuffer.length < 4) return [];
  const frames = [];
  let idx = 0;
  while (idx < mjpegBuffer.length - 1 && frames.length < maxFrames) {
    const start = mjpegBuffer.indexOf(Buffer.from([0xff, 0xd8]), idx);
    if (start === -1) break;
    const end = mjpegBuffer.indexOf(Buffer.from([0xff, 0xd9]), start + 2);
    if (end === -1) break;
    frames.push(mjpegBuffer.slice(start, end + 2));
    idx = end + 2;
  }
  return frames;
}

/**
 * Extracts up to `maxFrames` JPEG keyframe Buffers from a short MP4/MOV/WebM video buffer.
 */
async function extractVideoKeyframes(videoBuffer, maxFrames = 3) {
  const buf = Buffer.isBuffer(videoBuffer) ? videoBuffer : Buffer.from(videoBuffer || '');
  if (!buf || buf.length < 64) return [];
  const cap = Math.max(1, Math.min(5, Number(maxFrames) || 3));

  let mjpeg = await runFfmpeg(buf, [
    '-hide_banner',
    '-loglevel', 'error',
    '-i', 'pipe:0',
    '-vf', 'fps=1/2,scale=512:-2',
    '-frames:v', String(cap),
    '-f', 'image2pipe',
    '-vcodec', 'mjpeg',
    'pipe:1'
  ], 15000);

  let frames = splitMjpegFrames(mjpeg, cap);
  if (frames.length === 0) {
    mjpeg = await runFfmpeg(buf, [
      '-hide_banner',
      '-loglevel', 'error',
      '-i', 'pipe:0',
      '-vf', 'scale=512:-2',
      '-frames:v', '1',
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      'pipe:1'
    ], 15000);
    frames = splitMjpegFrames(mjpeg, 1);
  }
  return frames;
}

module.exports = {
  transcodeToWhatsAppOggOpus,
  transcodeToGeminiWav16k,
  extractVideoKeyframes
};
