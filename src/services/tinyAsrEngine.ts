// Isolated, easily reversible on-device TinyASR voice engine (single-threaded WASM).
// To revert back to the preserved legacy Gemini / Web Speech voice engine:
// 1. Change ACTIVE_VOICE_ENGINE below from 'tinyasr' to 'legacy', OR
// 2. Delete this file, src/services/tinyAsrEngine.test.ts, and public/tinyasr/,
//    and remove the TINYASR branch in src/components/PageCanvasSurface.tsx.

export type VoiceEngineMode = 'tinyasr' | 'legacy';

/**
 * Single switch controlling which voice typing engine is active.
 * Legacy voice code and GEMINI_API_KEY remain untouched for summarization and instant revert.
 */
export const ACTIVE_VOICE_ENGINE: VoiceEngineMode = 'tinyasr';

export const TINYASR_CACHE_NAME = 'daybook-tinyasr-v1';
export const VOICE_ENGINE_STORAGE_KEY = 'daybook.voice.engine';
export const TINYASR_LANGUAGE_STORAGE_KEY = 'daybook.tinyasr.lang';
export const TINYASR_ALLOWED_MODEL_ORIGIN_PREFIX =
  'https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/';

export const TINYASR_ASSETS = {
  wasmRelaxed: '/tinyasr/tinyasr-relaxed.wasm',
  wasmStandard: '/tinyasr/tinyasr.wasm',
  worker: '/tinyasr/worker.js',
  vadUrl: `${TINYASR_ALLOWED_MODEL_ORIGIN_PREFIX}silero_vad.onnx.gz`,
  vadApproxBytes: 1_936_861,
} as const;

export interface TinyAsrLanguageOption {
  id: string;
  label: string;
  nativeLabel: string;
  modelFile: string;
  modelCode: string;
  approxBytes: number;
}

// Verified model packs from https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models.json
export const TINYASR_LANGUAGES: readonly TinyAsrLanguageOption[] = [
  { id: 'en', label: 'English', nativeLabel: 'English', modelFile: 'en.tzf', modelCode: 'en-US', approxBytes: 35_370_459 },
  { id: 'bn', label: 'Bengali', nativeLabel: 'বাংলা', modelFile: 'bn.tzf', modelCode: 'bn', approxBytes: 35_834_382 },
  { id: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी', modelFile: 'hi-mr-ur.tzf', modelCode: 'hi', approxBytes: 31_800_000 },
  { id: 'ur', label: 'Urdu', nativeLabel: 'اردو', modelFile: 'hi-mr-ur.tzf', modelCode: 'ur', approxBytes: 31_800_000 },
  { id: 'mr', label: 'Marathi', nativeLabel: 'मराठी', modelFile: 'hi-mr-ur.tzf', modelCode: 'mr', approxBytes: 31_800_000 },
  { id: 'ta', label: 'Tamil', nativeLabel: 'தமிழ்', modelFile: 'ta-te-kn-ml.tzf', modelCode: 'ta', approxBytes: 37_000_000 },
  { id: 'te', label: 'Telugu', nativeLabel: 'తెలుగు', modelFile: 'ta-te-kn-ml.tzf', modelCode: 'te', approxBytes: 37_000_000 },
  { id: 'ml', label: 'Malayalam', nativeLabel: 'മലയാളം', modelFile: 'ta-te-kn-ml.tzf', modelCode: 'ml', approxBytes: 37_000_000 },
  { id: 'kn', label: 'Kannada', nativeLabel: 'ಕನ್ನಡ', modelFile: 'ta-te-kn-ml.tzf', modelCode: 'kn', approxBytes: 37_000_000 },
  { id: 'gu', label: 'Gujarati', nativeLabel: 'ગુજરાતી', modelFile: 'gu-bn-pa-si-or-as.tzf', modelCode: 'gu', approxBytes: 36_500_000 },
  { id: 'pa', label: 'Punjabi', nativeLabel: 'ਪੰਜਾਬੀ', modelFile: 'gu-bn-pa-si-or-as.tzf', modelCode: 'pa', approxBytes: 36_500_000 },
  { id: 'as', label: 'Assamese', nativeLabel: 'অসমীয়া', modelFile: 'gu-bn-pa-si-or-as.tzf', modelCode: 'as', approxBytes: 36_500_000 },
  { id: 'or', label: 'Odia', nativeLabel: 'ଓଡ଼ିଆ', modelFile: 'gu-bn-pa-si-or-as.tzf', modelCode: 'or', approxBytes: 36_500_000 },
  { id: 'si', label: 'Sinhala', nativeLabel: 'සිංහල', modelFile: 'gu-bn-pa-si-or-as.tzf', modelCode: 'si', approxBytes: 36_500_000 },
  { id: 'ar', label: 'Arabic', nativeLabel: 'العربية', modelFile: 'ar.tzf', modelCode: 'ar', approxBytes: 31_300_000 },
  { id: 'es', label: 'Spanish', nativeLabel: 'Español', modelFile: 'en-es-it-pt.tzf', modelCode: 'es', approxBytes: 32_200_000 },
  { id: 'pt', label: 'Portuguese', nativeLabel: 'Português', modelFile: 'en-es-it-pt.tzf', modelCode: 'pt', approxBytes: 32_200_000 },
  { id: 'it', label: 'Italian', nativeLabel: 'Italiano', modelFile: 'en-es-it-pt.tzf', modelCode: 'it', approxBytes: 32_200_000 },
  { id: 'fr', label: 'French', nativeLabel: 'Français', modelFile: 'fr-de.tzf', modelCode: 'fr', approxBytes: 32_300_000 },
  { id: 'de', label: 'German', nativeLabel: 'Deutsch', modelFile: 'fr-de.tzf', modelCode: 'de', approxBytes: 32_300_000 },
  { id: 'ru', label: 'Russian', nativeLabel: 'Русский', modelFile: 'en-ru-uk.tzf', modelCode: 'ru', approxBytes: 33_400_000 },
  { id: 'uk', label: 'Ukrainian', nativeLabel: 'Українська', modelFile: 'en-ru-uk.tzf', modelCode: 'uk', approxBytes: 33_400_000 },
  { id: 'zh', label: 'Chinese (Simplified)', nativeLabel: '中文', modelFile: 'zh.tzf', modelCode: 'zh-Hans', approxBytes: 37_200_000 },
  { id: 'ja', label: 'Japanese', nativeLabel: '日本語', modelFile: 'ja.tzf', modelCode: 'ja', approxBytes: 37_000_000 },
  { id: 'ko', label: 'Korean', nativeLabel: '한국어', modelFile: 'ko.tzf', modelCode: 'ko', approxBytes: 36_000_000 },
  { id: 'id', label: 'Indonesian', nativeLabel: 'Bahasa Indonesia', modelFile: 'id-ms.tzf', modelCode: 'id', approxBytes: 31_300_000 },
  { id: 'ms', label: 'Malay', nativeLabel: 'Bahasa Melayu', modelFile: 'id-ms.tzf', modelCode: 'ms', approxBytes: 31_300_000 },
  { id: 'tr', label: 'Turkish', nativeLabel: 'Türkçe', modelFile: 'tr-az.tzf', modelCode: 'tr', approxBytes: 31_300_000 },
  { id: 'vi', label: 'Vietnamese', nativeLabel: 'Tiếng Việt', modelFile: 'vi.tzf', modelCode: 'vi', approxBytes: 35_100_000 },
  { id: 'th', label: 'Thai', nativeLabel: 'ไทย', modelFile: 'th-lo.tzf', modelCode: 'th', approxBytes: 35_100_000 },
  { id: 'fa', label: 'Persian', nativeLabel: 'فارسی', modelFile: 'fa.tzf', modelCode: 'fa', approxBytes: 35_800_000 },
  { id: 'nl', label: 'Dutch', nativeLabel: 'Nederlands', modelFile: 'nl-sv-no-da-is-af.tzf', modelCode: 'nl', approxBytes: 36_500_000 },
  { id: 'pl', label: 'Polish', nativeLabel: 'Polski', modelFile: 'pl-cs-sk.tzf', modelCode: 'pl', approxBytes: 31_800_000 },
  { id: 'sv', label: 'Swedish', nativeLabel: 'Svenska', modelFile: 'nl-sv-no-da-is-af.tzf', modelCode: 'sv', approxBytes: 36_500_000 },
  { id: 'el', label: 'Greek', nativeLabel: 'Ελληνικά', modelFile: 'el.tzf', modelCode: 'el', approxBytes: 34_200_000 },
  { id: 'he', label: 'Hebrew', nativeLabel: 'עברית', modelFile: 'he.tzf', modelCode: 'he', approxBytes: 36_100_000 },
  { id: 'ro', label: 'Romanian', nativeLabel: 'Română', modelFile: 'ro-sq.tzf', modelCode: 'ro', approxBytes: 35_100_000 },
  { id: 'hu', label: 'Hungarian', nativeLabel: 'Magyar', modelFile: 'hu-fi-et.tzf', modelCode: 'hu', approxBytes: 36_200_000 },
  { id: 'fi', label: 'Finnish', nativeLabel: 'Suomi', modelFile: 'hu-fi-et.tzf', modelCode: 'fi', approxBytes: 36_200_000 },
  { id: 'da', label: 'Danish', nativeLabel: 'Dansk', modelFile: 'nl-sv-no-da-is-af.tzf', modelCode: 'da', approxBytes: 36_500_000 },
  { id: 'cs', label: 'Czech', nativeLabel: 'Čeština', modelFile: 'pl-cs-sk.tzf', modelCode: 'cs', approxBytes: 31_800_000 },
] as const;

export const TINYASR_SUPPORTED_EN_VARIANTS = ['en-US', 'en-CA', 'en-GB', 'en-AU'] as const;
export type TinyAsrEnglishVariant = (typeof TINYASR_SUPPORTED_EN_VARIANTS)[number];

export interface TinyAsrWord {
  text: string;
  join?: boolean;
  start?: number;
}

export type TinyAsrWorkerEvent =
  | { type: 'commit'; words: TinyAsrWord[] }
  | { type: 'replace'; words: TinyAsrWord[] }
  | { type: 'partial'; open: TinyAsrWord[]; tail: TinyAsrWord[] };

export interface TinyAsrTranscriptState {
  committed: TinyAsrWord[];
  open: TinyAsrWord[];
  tail: TinyAsrWord[];
}

export interface TinyAsrRenderedTranscript {
  finalText: string;
  interimText: string;
}

export interface TinyAsrSessionCallbacks {
  languageId?: string;
  onStatus?: (message: string | null) => void;
  onReady?: () => void;
  onTranscript?: (finalText: string, interimText: string) => void;
  onLevel?: (bars: number[], energy: number) => void;
  onError?: (message: string) => void;
}

export interface TinyAsrSessionHandle {
  stop: () => Promise<string>;
  cancel: () => void;
}

// ---------- Pure helpers (unit-tested in tinyAsrEngine.test.ts) ----------

export function getTinyAsrLanguageOption(languageId?: string): TinyAsrLanguageOption {
  const normalized = (languageId || '').trim().toLowerCase();
  const found = TINYASR_LANGUAGES.find((entry) => entry.id === normalized);
  return found ?? TINYASR_LANGUAGES[0];
}

export function getTinyAsrModelUrl(option: TinyAsrLanguageOption): string {
  return `${TINYASR_ALLOWED_MODEL_ORIGIN_PREFIX}${option.modelFile}.gz`;
}

export function resolveTinyAsrSessionCode(
  option: TinyAsrLanguageOption,
  browserLanguage?: string,
): string {
  if (option.id === 'en') {
    return pickTinyAsrLanguage(browserLanguage);
  }
  return option.modelCode;
}

export function getSavedTinyAsrLanguageId(): string {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(TINYASR_LANGUAGE_STORAGE_KEY) : null;
    if (raw) {
      return getTinyAsrLanguageOption(raw).id;
    }
  } catch {
    // ignore storage errors
  }
  return 'en';
}

export function saveTinyAsrLanguageId(languageId: string): string {
  const resolved = getTinyAsrLanguageOption(languageId).id;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(TINYASR_LANGUAGE_STORAGE_KEY, resolved);
    }
  } catch {
    // ignore storage errors
  }
  return resolved;
}

export function getSavedVoiceEngineChoice(): VoiceEngineMode | null {
  try {
    const raw =
      typeof localStorage !== 'undefined' ? localStorage.getItem(VOICE_ENGINE_STORAGE_KEY) : null;
    if (raw === 'tinyasr' || raw === 'legacy') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function saveVoiceEngineChoice(mode: VoiceEngineMode): VoiceEngineMode {
  const normalized: VoiceEngineMode = mode === 'legacy' ? 'legacy' : 'tinyasr';
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(VOICE_ENGINE_STORAGE_KEY, normalized);
    }
  } catch {
    // ignore storage errors
  }
  return normalized;
}

export type RadialVoiceAction = 'stop' | 'pick-engine' | 'pick-language' | 'start-legacy';

export function resolveRadialVoiceAction(
  savedEngine: VoiceEngineMode | null,
  isListening: boolean,
): RadialVoiceAction {
  if (isListening) return 'stop';
  if (savedEngine === null) return 'pick-engine';
  if (savedEngine === 'tinyasr') return 'pick-language';
  return 'start-legacy';
}

export function isAllowedTinyAsrModelUrl(url: string): boolean {
  if (typeof url !== 'string' || !url.startsWith(TINYASR_ALLOWED_MODEL_ORIGIN_PREFIX)) {
    return false;
  }
  const rest = url.slice(TINYASR_ALLOWED_MODEL_ORIGIN_PREFIX.length);
  return rest.length > 0 && !rest.includes('..') && !rest.includes('?') && !rest.includes('#');
}

export function clampProgressPercent(receivedBytes: number, totalBytes: number): number {
  if (!Number.isFinite(receivedBytes) || !Number.isFinite(totalBytes) || totalBytes <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round((receivedBytes / totalBytes) * 100)));
}

export function isGzipBuffer(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 2) return false;
  const view = new Uint8Array(buf, 0, 2);
  return view[0] === 0x1f && view[1] === 0x8b;
}

export function pickTinyAsrLanguage(browserLanguage?: string): TinyAsrEnglishVariant {
  const normalized = (browserLanguage || '').trim().toLowerCase();
  if (normalized.startsWith('en-gb') || normalized.startsWith('en-ie') || normalized.startsWith('en-nz')) {
    return 'en-GB';
  }
  if (normalized.startsWith('en-au')) return 'en-AU';
  if (normalized.startsWith('en-ca')) return 'en-CA';
  return 'en-US';
}

export function formatTinyAsrWords(words: TinyAsrWord[]): string {
  let out = '';
  for (let i = 0; i < words.length; i += 1) {
    const w = words[i];
    if (!w || typeof w.text !== 'string') continue;
    if (w.text === '\n' || w.text === '\n\n') {
      out += w.text;
      continue;
    }
    const needsSpace = out.length > 0 && !out.endsWith('\n') && !w.join;
    out += (needsSpace ? ' ' : '') + w.text;
  }
  return out;
}

export function createEmptyTranscriptState(): TinyAsrTranscriptState {
  return { committed: [], open: [], tail: [] };
}

export function applyTinyAsrEvents(
  state: TinyAsrTranscriptState,
  events: TinyAsrWorkerEvent[],
): { state: TinyAsrTranscriptState; rendered: TinyAsrRenderedTranscript } {
  let committed = state.committed;
  let open = state.open;
  let tail = state.tail;

  for (const ev of events) {
    if (!ev || typeof ev !== 'object') continue;
    if (ev.type === 'commit' && Array.isArray(ev.words)) {
      committed = [...committed, ...ev.words];
      open = [];
      tail = [];
    } else if (ev.type === 'replace' && Array.isArray(ev.words)) {
      committed = [...ev.words];
      open = [];
      tail = [];
    } else if (ev.type === 'partial') {
      open = Array.isArray(ev.open) ? ev.open : [];
      tail = Array.isArray(ev.tail) ? ev.tail : [];
    }
  }

  const finalText = formatTinyAsrWords(committed).trim();
  const interimParts = [...open, ...tail];
  const interimText = formatTinyAsrWords(interimParts).trim();

  return {
    state: { committed, open, tail },
    rendered: { finalText, interimText },
  };
}

export function joinTinyAsrText(finalText: string, interimText: string): string {
  const f = finalText.trim();
  const t = interimText.trim();
  if (!f) return t;
  if (!t) return f;
  return `${f} ${t}`;
}

/**
 * Linear interpolation resampler to 16 kHz mono Float32Array (used when AudioWorklet
 * is unavailable). Uses a 3-tap box average when downsampling >= 2x to reduce aliasing.
 */
export function resampleFloat32To16k(input: Float32Array, inputSampleRate: number): Float32Array {
  if (input.length === 0 || !Number.isFinite(inputSampleRate) || inputSampleRate <= 0) {
    return new Float32Array(0);
  }
  const targetRate = 16000;
  if (Math.abs(inputSampleRate - targetRate) < 1) {
    return input.slice();
  }
  const ratio = inputSampleRate / targetRate;
  const n = input.length;
  const smoothed = new Float32Array(n);
  if (ratio >= 2) {
    for (let i = 0; i < n; i += 1) {
      const a = i > 0 ? input[i - 1] : input[0];
      const b = input[i];
      const c = i + 1 < n ? input[i + 1] : input[n - 1];
      smoothed[i] = (a + b + c) / 3;
    }
  } else {
    smoothed.set(input);
  }
  const outLen = Math.max(1, Math.floor(n / ratio));
  const output = new Float32Array(outLen);
  for (let i = 0; i < outLen; i += 1) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = smoothed[idx] ?? 0;
    const s1 = smoothed[Math.min(n - 1, idx + 1)] ?? s0;
    output[i] = s0 + (s1 - s0) * frac;
  }
  return output;
}

// ---------- Runtime singleton loader & worker manager ----------

interface WorkerReply {
  type: string;
  gen?: number;
  file?: string;
  ev?: TinyAsrWorkerEvent[];
  request?: string;
  text?: string;
}

let sharedWorker: Worker | null = null;
let workerReadyPromise: Promise<Worker> | null = null;
const loadedModels = new Set<string>();
const modelLoadPromises = new Map<string, Promise<void>>();
let generationCounter = 0;
let activeEventHandler: ((msg: WorkerReply) => void) | null = null;

async function openModelCache(): Promise<Cache | null> {
  try {
    if (typeof caches === 'undefined') return null;
    return await caches.open(TINYASR_CACHE_NAME);
  } catch {
    return null;
  }
}

export async function isTinyAsrLanguageCached(languageId: string): Promise<boolean> {
  const option = getTinyAsrLanguageOption(languageId);
  if (loadedModels.has(option.modelFile)) return true;
  const cache = await openModelCache();
  if (!cache) return false;
  try {
    const match = await cache.match(getTinyAsrModelUrl(option));
    return Boolean(match && match.ok);
  } catch {
    return false;
  }
}

export async function preloadTinyAsrLanguage(
  languageId: string,
  onStatus?: (message: string | null) => void,
): Promise<void> {
  const option = getTinyAsrLanguageOption(languageId);
  await ensureModelLoaded(option, onStatus);
  onStatus?.(null);
}

async function gunzipIfNeeded(buf: ArrayBuffer): Promise<ArrayBuffer> {
  if (!isGzipBuffer(buf)) return buf;
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser does not support gzip decompression for TinyASR models.');
  }
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

async function fetchAndCacheBinary(
  url: string,
  approxBytes: number,
  onProgress?: (percent: number, loadedMb: number, totalMb: number) => void,
): Promise<ArrayBuffer> {
  if (!isAllowedTinyAsrModelUrl(url)) {
    throw new Error('Blocked unverified TinyASR model URL.');
  }

  const cache = await openModelCache();
  if (cache) {
    try {
      const cached = await cache.match(url);
      if (cached && cached.ok) {
        onProgress?.(100, approxBytes / 1e6, approxBytes / 1e6);
        return await cached.arrayBuffer();
      }
    } catch {
      // fall through to network fetch
    }
  }

  const resp = await fetch(url, { mode: 'cors', credentials: 'omit' });
  if (!resp.ok) {
    throw new Error(`Could not download TinyASR asset (HTTP ${resp.status}).`);
  }

  const headerLen = Number(resp.headers.get('content-length') || 0);
  const totalBytes = headerLen > 0 ? headerLen : approxBytes;

  let rawBytes: Uint8Array;
  if (resp.body && typeof resp.body.getReader === 'function') {
    const reader = resp.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    onProgress?.(0, 0, totalBytes / 1e6);
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        received += value.length;
        onProgress?.(
          clampProgressPercent(received, totalBytes),
          received / 1e6,
          totalBytes / 1e6,
        );
      }
    }
    rawBytes = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
      rawBytes.set(chunk, offset);
      offset += chunk.length;
    }
  } else {
    const buf = await resp.arrayBuffer();
    rawBytes = new Uint8Array(buf);
    onProgress?.(100, rawBytes.byteLength / 1e6, rawBytes.byteLength / 1e6);
  }

  const copyForReturn = new ArrayBuffer(rawBytes.byteLength);
  new Uint8Array(copyForReturn).set(rawBytes);

  if (cache) {
    try {
      await cache.put(
        url,
        new Response(copyForReturn.slice(0), {
          headers: { 'Content-Type': 'application/octet-stream' },
        }),
      );
    } catch {
      // quota exceeded or storage unavailable: keep running from memory
    }
  }

  return copyForReturn;
}

async function fetchBestWasmBinary(): Promise<ArrayBuffer> {
  try {
    const relaxedResp = await fetch(TINYASR_ASSETS.wasmRelaxed);
    if (relaxedResp.ok) {
      const relaxedBuf = await relaxedResp.arrayBuffer();
      if (typeof WebAssembly !== 'undefined' && WebAssembly.validate(relaxedBuf)) {
        return relaxedBuf;
      }
    }
  } catch {
    // fall back to standard SIMD WASM
  }
  const stdResp = await fetch(TINYASR_ASSETS.wasmStandard);
  if (!stdResp.ok) {
    throw new Error(`Could not load TinyASR WASM runtime (HTTP ${stdResp.status}).`);
  }
  return stdResp.arrayBuffer();
}

function attachWorkerDispatcher(worker: Worker) {
  worker.addEventListener('message', (event: MessageEvent<WorkerReply>) => {
    const msg = event.data;
    if (msg && activeEventHandler) {
      activeEventHandler(msg);
    }
  });
}

async function ensureWorkerReady(onStatus?: (message: string | null) => void): Promise<Worker> {
  if (sharedWorker && workerReadyPromise) {
    return workerReadyPromise;
  }

  workerReadyPromise = (async () => {
    onStatus?.('Loading TinyASR runtime…');
    const [wasmBuf, vadCompressed] = await Promise.all([
      fetchBestWasmBinary(),
      fetchAndCacheBinary(TINYASR_ASSETS.vadUrl, TINYASR_ASSETS.vadApproxBytes),
    ]);
    const vadBuf = await gunzipIfNeeded(vadCompressed);

    const worker = new Worker(TINYASR_ASSETS.worker);
    attachWorkerDispatcher(worker);

    await new Promise<void>((resolve, reject) => {
      const timeoutId = window.setTimeout(() => {
        reject(new Error('TinyASR worker initialization timed out.'));
      }, 20000);

      const handleInit = (event: MessageEvent<WorkerReply>) => {
        const msg = event.data;
        if (!msg) return;
        if (msg.type === 'ready') {
          window.clearTimeout(timeoutId);
          worker.removeEventListener('message', handleInit);
          worker.removeEventListener('error', handleErr);
          resolve();
        } else if (msg.type === 'error' && msg.request === 'init') {
          window.clearTimeout(timeoutId);
          worker.removeEventListener('message', handleInit);
          worker.removeEventListener('error', handleErr);
          reject(new Error(msg.text || 'TinyASR failed to initialize.'));
        }
      };

      const handleErr = (err: ErrorEvent) => {
        window.clearTimeout(timeoutId);
        worker.removeEventListener('message', handleInit);
        worker.removeEventListener('error', handleErr);
        reject(new Error(err.message || 'TinyASR worker failed to start.'));
      };

      worker.addEventListener('message', handleInit);
      worker.addEventListener('error', handleErr);
      worker.postMessage({ type: 'init', wasm: wasmBuf, vad: vadBuf }, [wasmBuf, vadBuf]);
    });

    sharedWorker = worker;
    return worker;
  })().catch((err) => {
    workerReadyPromise = null;
    if (sharedWorker) {
      sharedWorker.terminate();
      sharedWorker = null;
    }
    throw err;
  });

  return workerReadyPromise;
}

async function ensureModelLoaded(
  option: TinyAsrLanguageOption,
  onStatus?: (message: string | null) => void,
): Promise<Worker> {
  const worker = await ensureWorkerReady(onStatus);
  if (loadedModels.has(option.modelFile)) return worker;

  const existing = modelLoadPromises.get(option.modelFile);
  if (existing) {
    await existing;
    return worker;
  }

  const loadPromise = (async () => {
    const modelUrl = getTinyAsrModelUrl(option);
    const compressed = await fetchAndCacheBinary(
      modelUrl,
      option.approxBytes,
      (percent, loadedMb, totalMb) => {
        if (percent >= 100) {
          onStatus?.(`Preparing TinyASR (${option.label})…`);
        } else {
          onStatus?.(
            `Downloading TinyASR (${option.label})… ${percent}% (${loadedMb.toFixed(1)}/${totalMb.toFixed(1)} MB)`,
          );
        }
      },
    );
    onStatus?.(`Preparing TinyASR (${option.label})…`);
    const modelBuf = await gunzipIfNeeded(compressed);

    await new Promise<void>((resolve, reject) => {
      const timeoutId = window.setTimeout(() => {
        reject(new Error(`TinyASR ${option.label} model load timed out.`));
      }, 30000);

      const handleLoad = (event: MessageEvent<WorkerReply>) => {
        const msg = event.data;
        if (!msg) return;
        if (msg.type === 'loaded' && msg.file === option.modelFile) {
          window.clearTimeout(timeoutId);
          worker.removeEventListener('message', handleLoad);
          resolve();
        } else if (
          msg.type === 'error' &&
          msg.request === 'model' &&
          msg.file === option.modelFile
        ) {
          window.clearTimeout(timeoutId);
          worker.removeEventListener('message', handleLoad);
          reject(new Error(msg.text || `Could not load TinyASR (${option.label}).`));
        }
      };

      worker.addEventListener('message', handleLoad);
      worker.postMessage(
        { type: 'model', file: option.modelFile, buf: modelBuf },
        [modelBuf],
      );
    });

    loadedModels.add(option.modelFile);
  })().catch((err) => {
    modelLoadPromises.delete(option.modelFile);
    throw err;
  });

  modelLoadPromises.set(option.modelFile, loadPromise);
  await loadPromise;
  return worker;
}

const WORKLET_PROCESSOR_SOURCE = `
class DaybookTinyAsrProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
    this.t = 0;
    this.prevRaw = 0;
    this.prevSmooth = 0;
    this.buf = [];
  }
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (!channel || channel.length === 0) return true;
    const ratio = this.ratio;
    const n = channel.length;
    const smooth = new Float32Array(n);
    for (let j = 0; j < n; j++) {
      const a = j > 0 ? channel[j - 1] : this.prevRaw;
      const b = channel[j];
      const c = j + 1 < n ? channel[j + 1] : b;
      smooth[j] = ratio >= 2 ? (a + b + c) / 3 : b;
    }
    let t = this.t;
    while (t < n - 1) {
      const k = Math.floor(t);
      const frac = t - k;
      const s0 = k < 0 ? this.prevSmooth : smooth[k];
      this.buf.push(s0 + (smooth[k + 1] - s0) * frac);
      t += ratio;
    }
    this.t = t - n;
    this.prevRaw = channel[n - 1];
    this.prevSmooth = smooth[n - 1];
    if (this.buf.length >= 640) {
      const out = Float32Array.from(this.buf);
      this.buf.length = 0;
      this.port.postMessage(out, [out.buffer]);
    }
    return true;
  }
}
registerProcessor('daybook-tinyasr-pcm', DaybookTinyAsrProcessor);
`;

interface MicPipeline {
  stream: MediaStream;
  ctx: AudioContext;
  node: AudioWorkletNode | ScriptProcessorNode | null;
  gain: GainNode | null;
  rafId: number;
}

function closeMicPipeline(pipeline: MicPipeline | null) {
  if (!pipeline) return;
  if (pipeline.rafId) {
    window.cancelAnimationFrame(pipeline.rafId);
  }
  if (pipeline.node) {
    try {
      if ('port' in pipeline.node) {
        pipeline.node.port.onmessage = null;
      } else {
        pipeline.node.onaudioprocess = null;
      }
      pipeline.node.disconnect();
    } catch {
      // ignore disconnect errors
    }
  }
  if (pipeline.gain) {
    try {
      pipeline.gain.disconnect();
    } catch {
      // ignore disconnect errors
    }
  }
  pipeline.stream.getTracks().forEach((track) => track.stop());
  pipeline.ctx.close().catch(() => {});
}

async function openMicPipeline(
  rawAudio: boolean,
  onChunk: (samples: Float32Array) => void,
  onLevel?: (bars: number[], energy: number) => void,
): Promise<MicPipeline> {
  const constraints: MediaStreamConstraints = {
    audio: rawAudio
      ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      : true,
  };
  const stream = await navigator.mediaDevices.getUserMedia(constraints);
  const AudioCtxCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtxCtor) {
    stream.getTracks().forEach((t) => t.stop());
    throw new Error('AudioContext is not supported in this browser.');
  }

  let ctx: AudioContext | null = null;
  let node: AudioWorkletNode | ScriptProcessorNode | null = null;
  let gain: GainNode | null = null;
  let workletUrl: string | null = null;
  let rafId = 0;

  try {
    ctx = new AudioCtxCtor();
    const source = ctx.createMediaStreamSource(stream);

    if (onLevel) {
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);
      const freq = new Uint8Array(analyser.frequencyBinCount);
      const time = new Uint8Array(analyser.fftSize);
      const prevBars = [0.22, 0.22, 0.22, 0.22, 0.22, 0.22, 0.22];
      const tick = () => {
        analyser.getByteFrequencyData(freq);
        analyser.getByteTimeDomainData(time);
        let sumSq = 0;
        for (let i = 0; i < time.length; i += 1) {
          const v = (time[i] - 128) / 128;
          sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / time.length);
        const energy = Math.max(0, Math.min(1, rms * 5.2));
        const bandStep = Math.max(1, Math.floor(freq.length / 7));
        for (let b = 0; b < 7; b += 1) {
          let sum = 0;
          for (let k = 0; k < bandStep; k += 1) {
            sum += freq[b * bandStep + k] ?? 0;
          }
          const raw = sum / (bandStep * 255);
          prevBars[b] = prevBars[b] * 0.5 + Math.max(0.18, raw * 1.35) * 0.5;
        }
        onLevel(prevBars.slice(), energy);
        rafId = window.requestAnimationFrame(tick);
      };
      rafId = window.requestAnimationFrame(tick);
    }

    if (ctx.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
      workletUrl = URL.createObjectURL(
        new Blob([WORKLET_PROCESSOR_SOURCE], { type: 'text/javascript' }),
      );
      await ctx.audioWorklet.addModule(workletUrl);
      const workletNode = new AudioWorkletNode(ctx, 'daybook-tinyasr-pcm');
      workletNode.port.onmessage = (ev: MessageEvent<Float32Array>) => {
        if (ev.data && ev.data.length > 0) {
          onChunk(ev.data);
        }
      };
      source.connect(workletNode);
      node = workletNode;
    } else {
      const processor = ctx.createScriptProcessor(2048, 1, 1);
      const sink = ctx.createGain();
      sink.gain.value = 0;
      const sampleRate = ctx.sampleRate;
      processor.onaudioprocess = (ev) => {
        const input = ev.inputBuffer.getChannelData(0);
        const resampled = resampleFloat32To16k(input, sampleRate);
        if (resampled.length > 0) onChunk(resampled);
      };
      source.connect(processor);
      processor.connect(sink);
      sink.connect(ctx.destination);
      node = processor;
      gain = sink;
    }

    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    return { stream, ctx, node, gain, rafId };
  } catch (err) {
    if (rafId) window.cancelAnimationFrame(rafId);
    closeMicPipeline(ctx ? { stream, ctx, node, gain, rafId: 0 } : null);
    if (!ctx) stream.getTracks().forEach((t) => t.stop());
    throw err;
  } finally {
    if (workletUrl) URL.revokeObjectURL(workletUrl);
  }
}

export async function startTinyAsrSession(
  callbacks: TinyAsrSessionCallbacks,
): Promise<TinyAsrSessionHandle> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    throw new Error('Microphone access is not available in this browser.');
  }

  let cancelled = false;
  let stopped = false;
  let pipeline: MicPipeline | null = null;
  let transcriptState = createEmptyTranscriptState();
  let lastRendered: TinyAsrRenderedTranscript = { finalText: '', interimText: '' };
  let stopResolver: ((text: string) => void) | null = null;
  let stopTimeoutId: number | null = null;

  const option = getTinyAsrLanguageOption(callbacks.languageId ?? getSavedTinyAsrLanguageId());
  const gen = ++generationCounter;

  const worker = await ensureModelLoaded(option, callbacks.onStatus);
  if (cancelled) {
    callbacks.onStatus?.(null);
    return { stop: async () => '', cancel: () => {} };
  }

  const handleWorkerMessage = (msg: WorkerReply) => {
    if (msg.gen !== gen) return;
    if (msg.type === 'events' && Array.isArray(msg.ev)) {
      const updated = applyTinyAsrEvents(transcriptState, msg.ev);
      transcriptState = updated.state;
      lastRendered = updated.rendered;
      callbacks.onTranscript?.(lastRendered.finalText, lastRendered.interimText);
    } else if (msg.type === 'stopped') {
      if (stopTimeoutId !== null) {
        window.clearTimeout(stopTimeoutId);
        stopTimeoutId = null;
      }
      if (activeEventHandler === handleWorkerMessage) {
        activeEventHandler = null;
      }
      const resolver = stopResolver;
      stopResolver = null;
      resolver?.(joinTinyAsrText(lastRendered.finalText, lastRendered.interimText));
    } else if (msg.type === 'error') {
      if (stopTimeoutId !== null) {
        window.clearTimeout(stopTimeoutId);
        stopTimeoutId = null;
      }
      if (activeEventHandler === handleWorkerMessage) {
        activeEventHandler = null;
      }
      callbacks.onError?.(msg.text || 'TinyASR recognition error.');
      const resolver = stopResolver;
      stopResolver = null;
      resolver?.(joinTinyAsrText(lastRendered.finalText, lastRendered.interimText));
    }
  };

  activeEventHandler = handleWorkerMessage;

  let peak = 0;
  let heardSamples = 0;
  let triedProcessedFallback = false;

  const onChunk = (samples: Float32Array) => {
    if (cancelled || stopped) return;
    for (let i = 0; i < samples.length; i += 1) {
      const abs = Math.abs(samples[i]);
      if (abs > peak) peak = abs;
    }
    heardSamples += samples.length;

    // Some laptops return silence on raw audio; reopen once with browser processing enabled.
    if (heardSamples >= 2 * 16000 && peak < 0.001 && !triedProcessedFallback) {
      triedProcessedFallback = true;
      heardSamples = 0;
      const oldPipeline = pipeline;
      pipeline = null;
      closeMicPipeline(oldPipeline);
      openMicPipeline(false, onChunk, callbacks.onLevel)
        .then((nextPipeline) => {
          if (cancelled || stopped) {
            closeMicPipeline(nextPipeline);
          } else {
            pipeline = nextPipeline;
          }
        })
        .catch((err) => {
          callbacks.onError?.(
            err instanceof Error ? err.message : 'Could not reopen microphone.',
          );
        });
    }

    worker.postMessage({ type: 'audio', gen, x: samples }, [samples.buffer]);
  };

  try {
    pipeline = await openMicPipeline(true, onChunk, callbacks.onLevel);
  } catch (err) {
    if (activeEventHandler === handleWorkerMessage) {
      activeEventHandler = null;
    }
    callbacks.onStatus?.(null);
    throw err;
  }

  if (cancelled) {
    closeMicPipeline(pipeline);
    pipeline = null;
    if (activeEventHandler === handleWorkerMessage) {
      activeEventHandler = null;
    }
    callbacks.onStatus?.(null);
    return { stop: async () => '', cancel: () => {} };
  }

  const lang = resolveTinyAsrSessionCode(
    option,
    typeof navigator !== 'undefined' ? navigator.language : 'en-US',
  );
  worker.postMessage({
    type: 'start',
    gen,
    file: option.modelFile,
    lang,
  });

  callbacks.onStatus?.(null);
  callbacks.onReady?.();

  return {
    stop: async () => {
      if (stopped || cancelled) {
        return joinTinyAsrText(lastRendered.finalText, lastRendered.interimText);
      }
      stopped = true;
      closeMicPipeline(pipeline);
      pipeline = null;

      return new Promise<string>((resolve) => {
        stopResolver = resolve;
        stopTimeoutId = window.setTimeout(() => {
          stopTimeoutId = null;
          if (activeEventHandler === handleWorkerMessage) {
            activeEventHandler = null;
          }
          const r = stopResolver;
          stopResolver = null;
          r?.(joinTinyAsrText(lastRendered.finalText, lastRendered.interimText));
        }, 3500);
        worker.postMessage({ type: 'stop', gen });
      });
    },
    cancel: () => {
      cancelled = true;
      closeMicPipeline(pipeline);
      pipeline = null;
      if (stopTimeoutId !== null) {
        window.clearTimeout(stopTimeoutId);
        stopTimeoutId = null;
      }
      if (activeEventHandler === handleWorkerMessage) {
        activeEventHandler = null;
      }
      stopResolver = null;
      worker.postMessage({ type: 'cancel', gen });
      callbacks.onStatus?.(null);
    },
  };
}
