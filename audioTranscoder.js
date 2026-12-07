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

function runFfmpeg(inputBuffer, args, timeoutMs = 12000) {
  return new Promise((resolve) => {
    if (!inputBuffer || !Buffer.isBuffer(inputBuffer) || inputBuffer.length === 0) {
      return resolve(null);
    }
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
}

/**
 * Converts WebM/WAV/MP3/M4A into WhatsApp Mobile-compatible OGG/Opus Voice Note.
 */
async function transcodeToWhatsAppOggOpus(inputBuffer, inputMime = '') {
  const buf = Buffer.isBuffer(inputBuffer) ? inputBuffer : Buffer.from(inputBuffer || '');
  const isOggMagic = buf.length > 4 && buf.slice(0, 4).toString('ascii') === 'OggS';
  if (isOggMagic && /ogg/i.test(inputMime || '')) {
    return { buffer: buf, mimeType: 'audio/ogg; codecs=opus', ptt: true, transcoded: false };
  }

  const outBuf = await runFfmpeg(buf, [
    '-hide_banner',
    '-loglevel', 'error',
    '-i', 'pipe:0',
    '-vn',
    '-c:a', 'libopus',
    '-b:a', '32k',
    '-ar', '48000',
    '-ac', '1',
    '-application', 'voip',
    '-f', 'ogg',
    'pipe:1'
  ]);

  if (outBuf && outBuf.length > 4 && outBuf.slice(0, 4).toString('ascii') === 'OggS') {
    return { buffer: outBuf, mimeType: 'audio/ogg; codecs=opus', ptt: true, transcoded: true };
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

module.exports = {
  transcodeToWhatsAppOggOpus,
  transcodeToGeminiWav16k
};
