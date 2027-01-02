/* eslint-disable no-restricted-globals */
// Standalone single-threaded Web Worker for TinyASR (Apache-2.0, dkaraush/tinyasr).
// Single-threaded WASM requires no COOP/COEP headers, keeping iframe previews,
// OAuth popups, and Vercel deployments working cleanly.

let ex = null;
let memBuf = null;
const models = {}; // file -> tinyasr_models pointer
const BEAM = 0; // 0 uses library default beam width (4)
let session = 0;
let activeModel = 0;
let activeGen = 0;
let vadBytes = null;

function mem() {
  return new Uint8Array(memBuf.buffer);
}

function readCString(ptr) {
  if (!ptr) return null;
  const bytes = mem();
  let end = ptr;
  while (bytes[end] !== 0) end += 1;
  return new TextDecoder().decode(bytes.subarray(ptr, end));
}

function putBytes(bytes) {
  const ptr = ex.tinyasr_alloc(bytes.length);
  mem().set(bytes, ptr);
  return [ptr, bytes.length];
}

function putCString(str) {
  return putBytes(new TextEncoder().encode(str + '\0'));
}

function freeSlice(slice) {
  ex.tinyasr_dealloc(slice[0], slice[1]);
}

function withPcm(samples, fn) {
  const byteLen = samples.length * 4;
  const ptr = ex.tinyasr_alloc(byteLen);
  try {
    new Float32Array(memBuf.buffer, ptr, samples.length).set(samples);
    return fn(ptr);
  } finally {
    ex.tinyasr_dealloc(ptr, byteLen);
  }
}

function parseEvents(ptr) {
  const raw = readCString(ptr);
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : [];
}

function loadModel(file, buf) {
  if (models[file]) return;
  const modelSlice = putBytes(new Uint8Array(buf));
  const vadSlice = putBytes(vadBytes);
  const errPtr = ex.tinyasr_alloc(256);
  mem()[errPtr] = 0;
  let modelPtr = 0;
  let errText = '';
  try {
    modelPtr = ex.tinyasr_load(
      modelSlice[0],
      modelSlice[1],
      vadSlice[0],
      vadSlice[1],
      errPtr,
      256,
    );
    errText = readCString(errPtr) || '';
  } finally {
    freeSlice(modelSlice);
    freeSlice(vadSlice);
    ex.tinyasr_dealloc(errPtr, 256);
  }
  if (!modelPtr) {
    throw new Error(errText || 'Could not load TinyASR model ' + file);
  }
  models[file] = modelPtr;
}

function createSession(lang) {
  const langSlice = putCString(lang || 'en-US');
  const errPtr = ex.tinyasr_alloc(512);
  mem()[errPtr] = 0;
  let s = 0;
  let errText = '';
  try {
    s = ex.tinyasr_session_new(
      activeModel,
      langSlice[0],
      ex.tinyasr_clock(),
      BEAM,
      0,
      errPtr,
      512,
    );
    errText = readCString(errPtr) || '';
  } finally {
    freeSlice(langSlice);
    ex.tinyasr_dealloc(errPtr, 512);
  }
  if (!s) {
    throw new Error(errText || 'Could not start TinyASR session');
  }
  return s;
}

function finishActiveSession() {
  if (!session) return;
  const s = session;
  session = 0;
  try {
    const ev = parseEvents(ex.tinyasr_session_finish(s));
    self.postMessage({ type: 'events', gen: activeGen, ev });
  } finally {
    ex.tinyasr_session_free(s);
  }
}

self.onmessage = async (event) => {
  const msg = event.data;
  if (!msg || typeof msg.type !== 'string') return;
  try {
    if (msg.type === 'init') {
      vadBytes = new Uint8Array(msg.vad);
      const module = await WebAssembly.compile(msg.wasm);
      const instance = await WebAssembly.instantiate(module, {
        env: { now: () => performance.now() / 1000 },
      });
      ex = instance.exports;
      memBuf = ex.memory;
      self.postMessage({ type: 'ready' });
    } else if (msg.type === 'model') {
      const start = performance.now();
      loadModel(msg.file, msg.buf);
      self.postMessage({
        type: 'loaded',
        file: msg.file,
        ms: Math.round(performance.now() - start),
      });
    } else if (msg.type === 'start') {
      if (session) {
        ex.tinyasr_session_free(session);
        session = 0;
      }
      activeGen = msg.gen;
      activeModel = models[msg.file];
      if (!activeModel) {
        throw new Error('TinyASR model not loaded: ' + msg.file);
      }
      session = createSession(msg.lang);
      self.postMessage({ type: 'started', gen: activeGen });
    } else if (msg.type === 'audio') {
      if (session && msg.gen === activeGen && msg.x && msg.x.length > 0) {
        const samples = msg.x instanceof Float32Array ? msg.x : new Float32Array(msg.x);
        const ev = parseEvents(
          withPcm(samples, (ptr) => ex.tinyasr_session_push(session, ptr, samples.length)),
        );
        if (ev.length > 0) {
          self.postMessage({ type: 'events', gen: activeGen, ev });
        }
      }
    } else if (msg.type === 'stop') {
      if (msg.gen === activeGen) {
        finishActiveSession();
      }
      self.postMessage({ type: 'stopped', gen: msg.gen });
    } else if (msg.type === 'cancel') {
      if (session && msg.gen === activeGen) {
        ex.tinyasr_session_free(session);
        session = 0;
      }
      self.postMessage({ type: 'cancelled', gen: msg.gen });
    }
  } catch (err) {
    self.postMessage({
      type: 'error',
      request: msg.type,
      file: msg.file,
      gen: msg.gen != null ? msg.gen : activeGen,
      text: err && err.message ? String(err.message) : String(err),
    });
  }
};
