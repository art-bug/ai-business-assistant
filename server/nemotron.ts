import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import type { NemotronStatus } from '../src/types.ts';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);

const MODEL_DIR_NAME = 'nemotron-3.5-asr-streaming-0.6b-1120ms-int8';
const MODEL_LABEL = 'NVIDIA Nemotron 3.5 ASR (0.6B INT8)';
const HF_BASE_URL =
  'https://huggingface.co/csukuangfj2/sherpa-onnx-nemotron-3.5-asr-streaming-0.6b-1120ms-int8-2026-06-11/resolve/main';

const REQUIRED_FILES: Array<{ name: string; approxBytes: number }> = [
  { name: 'tokens.txt', approxBytes: 120_000 },
  { name: 'decoder.int8.onnx', approxBytes: 15_000_000 },
  { name: 'joiner.int8.onnx', approxBytes: 9_500_000 },
  { name: 'encoder.int8.onnx', approxBytes: 657_600_000 },
];

const MODEL_DIR = path.join(process.cwd(), 'data', 'models', MODEL_DIR_NAME);

let downloadState: {
  downloading: boolean;
  progressPercent: number;
  downloadedBytes: number;
  totalBytes: number;
  currentFile: string;
  error: string;
} = {
  downloading: false,
  progressPercent: 0,
  downloadedBytes: 0,
  totalBytes: REQUIRED_FILES.reduce((sum, f) => sum + f.approxBytes, 0),
  currentFile: '',
  error: '',
};

let cachedRecognizer: unknown = null;

function isFileReady(filePath: string): boolean {
  try {
    const stat = fs.statSync(filePath);
    return stat.isFile() && stat.size > 1024;
  } catch {
    return false;
  }
}

export function isLocalNemotronInstalled(): boolean {
  return REQUIRED_FILES.every((f) => isFileReady(path.join(MODEL_DIR, f.name)));
}

export function getNemotronStatus(): NemotronStatus {
  const installed = isLocalNemotronInstalled();
  return {
    installed,
    downloading: downloadState.downloading,
    progressPercent: installed ? 100 : downloadState.progressPercent,
    downloadedBytes: downloadState.downloadedBytes,
    totalBytes: downloadState.totalBytes,
    currentFile: downloadState.currentFile,
    error: downloadState.error,
    modelLabel: MODEL_LABEL,
  };
}

async function runDownloadFlow(
  onFinish?: (ok: boolean, message: string) => void,
): Promise<void> {
  fs.mkdirSync(MODEL_DIR, { recursive: true });
  const totalApprox = REQUIRED_FILES.reduce((sum, f) => sum + f.approxBytes, 0);
  downloadState = {
    downloading: true,
    progressPercent: 0,
    downloadedBytes: 0,
    totalBytes: totalApprox,
    currentFile: REQUIRED_FILES[0].name,
    error: '',
  };

  let completedBytes = 0;

  try {
    const knownSizes = new Map<string, number>();
    for (const fileSpec of REQUIRED_FILES) {
      knownSizes.set(fileSpec.name, fileSpec.approxBytes);
    }

    for (const fileSpec of REQUIRED_FILES) {
      const targetPath = path.join(MODEL_DIR, fileSpec.name);
      if (isFileReady(targetPath)) {
        const size = fs.statSync(targetPath).size;
        knownSizes.set(fileSpec.name, size);
        completedBytes += size;
        continue;
      }

      downloadState.currentFile = fileSpec.name;
      const tempPath = `${targetPath}.part`;
      try {
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
      } catch {
        // ignore cleanup failure
      }

      const url = `${HF_BASE_URL}/${fileSpec.name}`;
      const res = await fetch(url, { redirect: 'follow' });
      if (!res.ok || !res.body) {
        throw new Error(
          `Ошибка загрузки ${fileSpec.name}: HTTP ${res.status}`,
        );
      }

      const contentLength = Number(res.headers.get('content-length') || 0);
      if (contentLength > 0) {
        knownSizes.set(fileSpec.name, contentLength);
        downloadState.totalBytes = Array.from(knownSizes.values()).reduce(
          (a, b) => a + b,
          0,
        );
      }

      let fileBytes = 0;
      const bodyStream = Readable.fromWeb(
        res.body as unknown as import('node:stream/web').ReadableStream<Uint8Array>,
      );
      bodyStream.on('data', (chunk: Buffer) => {
        fileBytes += chunk.length;
        const currentTotal = completedBytes + fileBytes;
        downloadState.downloadedBytes = currentTotal;
        downloadState.progressPercent = Math.min(
          99,
          Math.floor((currentTotal / Math.max(1, downloadState.totalBytes)) * 100),
        );
      });

      await pipeline(bodyStream, fs.createWriteStream(tempPath));
      fs.renameSync(tempPath, targetPath);
      completedBytes += fileBytes || contentLength;
      downloadState.downloadedBytes = completedBytes;
      downloadState.progressPercent = Math.min(
        99,
        Math.floor((completedBytes / Math.max(1, downloadState.totalBytes)) * 100),
      );
    }

    cachedRecognizer = null;
    downloadState = {
      downloading: false,
      progressPercent: 100,
      downloadedBytes: completedBytes,
      totalBytes: completedBytes || totalApprox,
      currentFile: '',
      error: '',
    };

    onFinish?.(true, `Модель ${MODEL_LABEL} успешно загружена и готова к работе`);
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    downloadState = {
      ...downloadState,
      downloading: false,
      currentFile: '',
      error: errMsg,
    };
    onFinish?.(false, errMsg);
  }
}

export function startNemotronDownload(
  onFinish?: (ok: boolean, message: string) => void,
): NemotronStatus {
  if (isLocalNemotronInstalled()) {
    downloadState.downloading = false;
    downloadState.progressPercent = 100;
    downloadState.error = '';
    return getNemotronStatus();
  }
  if (!downloadState.downloading) {
    void runDownloadFlow(onFinish);
  }
  return getNemotronStatus();
}

function getOrCreateRecognizer() {
  if (!isLocalNemotronInstalled()) {
    throw new Error('Локальная модель NVIDIA Nemotron ещё не установлена');
  }
  if (cachedRecognizer) {
    return cachedRecognizer as {
      createStream: () => {
        acceptWaveform: (obj: { samples: Float32Array; sampleRate: number }) => void;
        inputFinished: () => void;
      };
      isReady: (stream: unknown) => boolean;
      decode: (stream: unknown) => void;
      getResult: (stream: unknown) => { text?: string };
    };
  }

  const sherpaOnnx = require('sherpa-onnx-node') as {
    OnlineRecognizer: new (config: Record<string, unknown>) => unknown;
  };

  cachedRecognizer = new sherpaOnnx.OnlineRecognizer({
    featConfig: {
      sampleRate: 16000,
      featureDim: 128,
    },
    modelConfig: {
      transducer: {
        encoder: path.join(MODEL_DIR, 'encoder.int8.onnx'),
        decoder: path.join(MODEL_DIR, 'decoder.int8.onnx'),
        joiner: path.join(MODEL_DIR, 'joiner.int8.onnx'),
      },
      tokens: path.join(MODEL_DIR, 'tokens.txt'),
      numThreads: 2,
      provider: 'cpu',
      debug: 0,
    },
  });

  return cachedRecognizer as {
    createStream: () => {
      acceptWaveform: (obj: { samples: Float32Array; sampleRate: number }) => void;
      inputFinished: () => void;
    };
    isReady: (stream: unknown) => boolean;
    decode: (stream: unknown) => void;
    getResult: (stream: unknown) => { text?: string };
  };
}

export async function transcribeWithLocalNemotron(
  buffer: Buffer,
  fileName: string,
): Promise<{ text: string; audioDurationSec: number }> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nemotron-stt-'));
  const ext = path.extname(fileName || '.webm') || '.webm';
  const inputPath = path.join(tmpDir, `input${ext}`);
  const wavPath = path.join(tmpDir, 'audio_16k.wav');

  try {
    fs.writeFileSync(inputPath, buffer);
    await execFileAsync('ffmpeg', [
      '-y',
      '-i',
      inputPath,
      '-vn',
      '-acodec',
      'pcm_s16le',
      '-ac',
      '1',
      '-ar',
      '16000',
      wavPath,
    ]);

    const sherpaOnnx = require('sherpa-onnx-node') as {
      readWave: (filename: string) => { samples: Float32Array; sampleRate: number };
    };
    const wave = sherpaOnnx.readWave(wavPath);
    const audioDurationSec = wave.sampleRate > 0 ? wave.samples.length / wave.sampleRate : 1;

    const recognizer = getOrCreateRecognizer();
    const stream = recognizer.createStream();
    stream.acceptWaveform({ samples: wave.samples, sampleRate: wave.sampleRate });
    const tailPadding = new Float32Array(Math.floor(wave.sampleRate * 0.4));
    stream.acceptWaveform({ samples: tailPadding, sampleRate: wave.sampleRate });
    stream.inputFinished();

    while (recognizer.isReady(stream)) {
      recognizer.decode(stream);
    }

    const result = recognizer.getResult(stream);
    return {
      text: (result?.text || '').trim(),
      audioDurationSec: Math.max(1, Math.round(audioDurationSec)),
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
