import express from "express";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import multer from "multer";
import { GoogleGenAI, Type } from "@google/genai";
import dotenv from "dotenv";
import { SEASON_2025_2026_HARVESTS } from "./src/data/season2025_2026";
import { SEASON_2024_2025_HARVESTS } from "./src/data/season2024_2025";
import { SEASON_2023_2024_HARVESTS } from "./src/data/season2023_2024";
import { SEASON_2022_2023_HARVESTS } from "./src/data/season2022_2023";
import { SEASON_2016_2017_HARVESTS } from "./src/data/season2016_2017";
dotenv.config();

// Start of Firebase Server Initialization via REST API
const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID;
const FIREBASE_API_KEY = process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY;
const FIREBASE_DATABASE_ID = process.env.FIREBASE_FIRESTORE_DATABASE_ID || process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || '(default)';
const isFirebaseConfigured = !!FIREBASE_PROJECT_ID && !!FIREBASE_API_KEY;

if (isFirebaseConfigured) {
  console.log("[Firebase Server REST] Configurato con successo con Project ID:", FIREBASE_PROJECT_ID, "e Database ID:", FIREBASE_DATABASE_ID);
} else {
  console.warn("[Firebase Server REST] Credenziali mancanti in env. Modalità locale attiva.");
}

const SESSION_SECRET = (process.env.SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');
const SESSION_COOKIE_NAME = 'lake_session';
const PRIMARY_ADMIN_EMAIL = 'snecaj@gmail.com';

interface AuthSessionPayload {
  uid: string;
  email: string;
  role: 'admin' | 'socio' | 'quotista';
  iat: number;
  exp: number;
}

declare global {
  namespace Express {
    interface Request {
      authSession?: AuthSessionPayload;
      authViaCookieOnly?: boolean;
    }
  }
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64');
}

function safeStringEqual(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPasswordHash(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, hexKey] = parts;
  if (!salt || !hexKey) return false;
  try {
    const keyBuf = Buffer.from(hexKey, 'hex');
    const derived = crypto.scryptSync(password, salt, keyBuf.length);
    if (keyBuf.length !== derived.length) return false;
    return crypto.timingSafeEqual(keyBuf, derived);
  } catch {
    return false;
  }
}

function signSessionToken(payload: { uid: string; email: string; role: 'admin' | 'socio' | 'quotista' }, ttlSeconds = 60 * 60 * 24 * 30): string {
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: AuthSessionPayload = {
    uid: payload.uid,
    email: payload.email,
    role: payload.role,
    iat: now,
    exp: now + ttlSeconds
  };
  const body = base64UrlEncode(JSON.stringify(fullPayload));
  const sig = base64UrlEncode(crypto.createHmac('sha256', SESSION_SECRET).update(body).digest());
  return `${body}.${sig}`;
}

function verifySessionToken(token: string): AuthSessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;
  try {
    const expectedSig = base64UrlEncode(crypto.createHmac('sha256', SESSION_SECRET).update(body).digest());
    if (!safeStringEqual(sig, expectedSig)) return null;
    const parsed = JSON.parse(base64UrlDecode(body).toString('utf8')) as AuthSessionPayload;
    if (!parsed || !parsed.uid || !parsed.role || !parsed.exp) return null;
    const now = Math.floor(Date.now() / 1000);
    if (parsed.exp < now) return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(rawCookie: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!rawCookie) return result;
  for (const part of rawCookie.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function isSecureRequest(req: express.Request): boolean {
  if (req.secure) return true;
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim() === 'https') return true;
  return false;
}

function setSessionCookie(req: express.Request, res: express.Response, token: string, maxAgeSeconds = 60 * 60 * 24 * 30) {
  const secure = isSecureRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSeconds}`
  ];
  if (secure) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: express.Request, res: express.Response) {
  const secure = isSecureRequest(req);
  const base = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'Max-Age=0',
    'HttpOnly'
  ];
  res.append('Set-Cookie', [...base, ...(secure ? ['SameSite=None', 'Secure', 'Partitioned'] : ['SameSite=Lax'])].join('; '));
  res.append('Set-Cookie', [...base, 'SameSite=Lax'].join('; '));
}

const authAttempts = new Map<string, number[]>();
function checkRateLimit(key: string, maxAttempts = 15, windowMs = 15 * 60 * 1000): boolean {
  const now = Date.now();
  const timestamps = (authAttempts.get(key) || []).filter(t => now - t < windowMs);
  if (timestamps.length >= maxAttempts) {
    authAttempts.set(key, timestamps);
    return false;
  }
  timestamps.push(now);
  authAttempts.set(key, timestamps);
  return true;
}

function sanitizeUserRecord(u: Record<string, any>) {
  const { password: _pw, passwordHash: _ph, ...rest } = u;
  return {
    ...rest,
    hasPassword: Boolean((u.passwordHash && String(u.passwordHash).length > 0) || (u.password && String(u.password).length > 0))
  };
}

function parseFirestoreValue(valObj: any): any {
  if (!valObj || typeof valObj !== 'object') return undefined;
  if (valObj.stringValue !== undefined) return valObj.stringValue;
  if (valObj.doubleValue !== undefined) return Number(valObj.doubleValue);
  if (valObj.integerValue !== undefined) return parseInt(valObj.integerValue, 10);
  if (valObj.booleanValue !== undefined) return valObj.booleanValue;
  if (valObj.nullValue !== undefined) return null;
  if (valObj.timestampValue !== undefined) return valObj.timestampValue;
  if (valObj.arrayValue !== undefined) {
    const vals = Array.isArray(valObj.arrayValue.values) ? valObj.arrayValue.values : [];
    return vals.map(parseFirestoreValue);
  }
  if (valObj.mapValue !== undefined) {
    const out: Record<string, any> = {};
    const fields = valObj.mapValue.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = parseFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

function toFirestoreValue(val: any): Record<string, any> {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'boolean') return { booleanValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map(toFirestoreValue) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function parseFirestoreDoc(docJson: any): Record<string, any> {
  const result: Record<string, any> = {};
  if (docJson?.name) {
    const parts = String(docJson.name).split('/');
    result.id = parts[parts.length - 1];
  }
  if (docJson?.fields) {
    for (const [key, valObj] of Object.entries(docJson.fields) as any) {
      result[key] = parseFirestoreValue(valObj);
    }
  }
  if (!result.uid && result.id) {
    result.uid = result.id;
  }
  return result;
}

async function restGetDoc(collection: string, docId: string) {
  if (!isFirebaseConfigured) return null;
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/${FIREBASE_DATABASE_ID}/documents/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}?key=${FIREBASE_API_KEY}`;
  const res = await fetch(url);
  if (res.status === 404) return null;
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firestore REST GET error: ${res.status} - ${text}`);
  }
  const responseJson = await res.json();
  return parseFirestoreDoc(responseJson);
}

async function restListCollection(collection: string): Promise<Record<string, any>[]> {
  if (!isFirebaseConfigured) return [];
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/${FIREBASE_DATABASE_ID}/documents:runQuery?key=${FIREBASE_API_KEY}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: collection }]
      }
    })
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firestore REST RUNQUERY error: ${res.status} - ${text}`);
  }
  const rows = await res.json();
  const docs: Record<string, any>[] = [];
  if (Array.isArray(rows)) {
    for (const row of rows) {
      if (row && row.document) {
        docs.push(parseFirestoreDoc(row.document));
      }
    }
  }
  return docs;
}

async function restPatchFields(collection: string, docId: string, fields: Record<string, any>) {
  if (!isFirebaseConfigured) return null;
  const params = new URLSearchParams({ key: FIREBASE_API_KEY! });
  const firestoreFields: Record<string, any> = {};
  for (const [key, val] of Object.entries(fields)) {
    if (val === undefined) continue;
    params.append('updateMask.fieldPaths', key);
    firestoreFields[key] = toFirestoreValue(val);
  }
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/${FIREBASE_DATABASE_ID}/documents/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}?${params.toString()}`;
  const res = await fetch(url, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: firestoreFields })
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firestore REST PATCH fields error: ${res.status} - ${text}`);
  }
  return await res.json();
}

async function restSetDoc(collection: string, docId: string, fields: Record<string, any>) {
  if (!isFirebaseConfigured) return null;
  
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/${FIREBASE_DATABASE_ID}/documents/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}?key=${FIREBASE_API_KEY}`;
  
  const firestoreFields: Record<string, any> = {};
  for (const [key, val] of Object.entries(fields)) {
    if (val !== undefined) {
      firestoreFields[key] = toFirestoreValue(val);
    }
  }

  const res = await fetch(url, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: firestoreFields })
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firestore REST PATCH error: ${res.status} - ${text}`);
  }
  return await res.json();
}

async function restDeleteDoc(collection: string, docId: string) {
  if (!isFirebaseConfigured) return;
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/${FIREBASE_DATABASE_ID}/documents/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}?key=${FIREBASE_API_KEY}`;
  const res = await fetch(url, {
    method: 'DELETE'
  });
  if (res.status === 404) return;
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firestore REST DELETE error: ${res.status} - ${text}`);
  }
}

async function savePdfToFirestore(pdfPath: string) {
  if (!isFirebaseConfigured) {
    console.warn("[Firebase Server REST] Impossibile salvare su Firestore: credenziali non configurate.");
    return;
  }
  try {
    const dataBuffer = fs.readFileSync(pdfPath);
    const base64Str = dataBuffer.toString("base64");
    
    // Chunk size: 800 KB (819200 characters) - safest limit under 1MB
    const chunkSize = 800 * 1024;
    const chunks: string[] = [];
    for (let i = 0; i < base64Str.length; i += chunkSize) {
      chunks.push(base64Str.substring(i, i + chunkSize));
    }

    console.log(`[Firebase Server REST] Salvo PDF in ${chunks.length} frammenti su Firestore...`);

    // Write chunk documents under the permitted 'settings' collection
    for (let i = 0; i < chunks.length; i++) {
      await restSetDoc('settings', `regulation_pdf_chunk_${i}`, {
        index: i,
        data: chunks[i]
      });
    }

    // Write metadata under the permitted 'settings' collection
    await restSetDoc('settings', 'regulation_pdf_metadata', {
      totalChunks: chunks.length,
      size: dataBuffer.length,
      filename: 'regulation.pdf',
      updatedAt: new Date().toISOString()
    });

    // Clean up any old leftover chunks if the new PDF is smaller than the previous one
    for (let i = chunks.length; i < 100; i++) {
      try {
        await restDeleteDoc('settings', `regulation_pdf_chunk_${i}`);
      } catch (e) {
        break;
      }
    }
    console.log("[Firebase Server REST] PDF salvato correttamente su Firestore.");
  } catch (error) {
    console.error("[Firebase Server REST] Errore salvataggio PDF su Firestore:", error);
    throw error;
  }
}

async function restorePdfFromFirestore(pdfPath: string): Promise<boolean> {
  if (!isFirebaseConfigured) {
    console.warn("[Firebase Server REST] Impossibile ripristinare: credenziali non configurate.");
    return false;
  }
  try {
    const meta = await restGetDoc('settings', 'regulation_pdf_metadata');
    if (!meta) {
      console.log("[Firebase Server REST] Nessun PDF di regolamento trovato su Firestore.");
      return false;
    }
    const totalChunks = meta.totalChunks || 0;
    if (totalChunks === 0) return false;

    console.log(`[Firebase Server REST] Ripristino PDF da Firestore (${totalChunks} frammenti)...`);
    
    let base64Full = "";
    for (let i = 0; i < totalChunks; i++) {
      const chunkDoc = await restGetDoc('settings', `regulation_pdf_chunk_${i}`);
      if (!chunkDoc) {
        throw new Error(`Frammento regulation_pdf_chunk_${i} mancante su Firestore!`);
      }
      base64Full += chunkDoc.data || "";
    }

    const pdfBuffer = Buffer.from(base64Full, 'base64');
    
    // Ensure parent directory exists
    const dir = path.dirname(pdfPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    fs.writeFileSync(pdfPath, pdfBuffer);
    console.log(`[Firebase Server REST] PDF di regolamento ripristinato in: ${pdfPath}`);
    return true;
  } catch (error) {
    console.error("[Firebase Server REST] Errore durante il ripristino del PDF:", error);
    return false;
  }
}

async function deletePdfFromFirestore() {
  if (!isFirebaseConfigured) return;
  try {
    for (let i = 0; i < 100; i++) {
      try {
        await restDeleteDoc('settings', `regulation_pdf_chunk_${i}`);
      } catch (e) {
        break;
      }
    }
    await restDeleteDoc('settings', 'regulation_pdf_metadata');
    console.log("[Firebase Server REST] PDF e metadati rimossi da Firestore.");
  } catch (err) {
    console.error("[Firebase Server REST] Errore rimozione PDF da Firestore:", err);
  }
}

async function saveLogoToFirestore(logoPath: string) {
  if (!isFirebaseConfigured) return;
  try {
    const fileBuffer = fs.readFileSync(logoPath);
    const base64Data = fileBuffer.toString('base64');
    const chunkSize = 500 * 1024;
    const chunks: string[] = [];
    for (let i = 0; i < base64Data.length; i += chunkSize) {
      chunks.push(base64Data.substring(i, i + chunkSize));
    }
    await restSetDoc('settings', 'lake_logo_metadata', {
      filename: 'logo_lago.png',
      totalChunks: chunks.length,
      size: fileBuffer.length,
      updatedAt: new Date().toISOString()
    });
    for (let i = 0; i < chunks.length; i++) {
      await restSetDoc('settings', `lake_logo_chunk_${i}`, { data: chunks[i] });
    }
    console.log("[Firebase Server REST] Logo salvato correttamente su Firestore.");
  } catch (error) {
    console.error("[Firebase Server REST] Errore salvataggio Logo su Firestore:", error);
  }
}

async function restoreLogoFromFirestore(logoPath: string): Promise<boolean> {
  if (!isFirebaseConfigured) return false;
  try {
    const meta = await restGetDoc('settings', 'lake_logo_metadata');
    if (!meta || !meta.totalChunks) return false;
    let base64Full = "";
    for (let i = 0; i < meta.totalChunks; i++) {
      const chunkDoc = await restGetDoc('settings', `lake_logo_chunk_${i}`);
      if (!chunkDoc) return false;
      base64Full += chunkDoc.data || "";
    }
    const buffer = Buffer.from(base64Full, 'base64');
    const dir = path.dirname(logoPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(logoPath, buffer);
    console.log("[Firebase Server REST] Logo ripristinato da Firestore:", logoPath);
    return true;
  } catch (error) {
    console.error("[Firebase Server REST] Errore ripristino Logo:", error);
    return false;
  }
}

// Configure multer for PDF uploads
const pdfStorage = multer.diskStorage({
  destination: function (_req, _file, cb) {
    const publicDir = path.join(process.cwd(), 'public');
    try {
      if (!fs.existsSync(publicDir)) {
        fs.mkdirSync(publicDir, { recursive: true });
      }
      cb(null, publicDir);
    } catch (err) {
      cb(err as Error, publicDir);
    }
  },
  filename: function (_req, _file, cb) {
    cb(null, 'regulation.pdf');
  }
});

const uploadPdf = multer({ 
  storage: pdfStorage,
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/pdf') {
      cb(null, true);
    } else {
      cb(new Error('Only PDF files are allowed'));
    }
  }
});

// Configure multer for Logo uploads
const logoStorage = multer.diskStorage({
  destination: function (_req, _file, cb) {
    const publicDir = path.join(process.cwd(), 'public');
    try {
      if (!fs.existsSync(publicDir)) {
        fs.mkdirSync(publicDir, { recursive: true });
      }
      cb(null, publicDir);
    } catch (err) {
      cb(err as Error, publicDir);
    }
  },
  filename: function (_req, _file, cb) {
    cb(null, 'logo_lago.png');
  }
});

const uploadLogo = multer({
  storage: logoStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Solo file immagine sono consentiti'));
    }
  }
});

// Initialize Gemini client lazily to avoid crashing if key is missing at startup
let aiClientInstance: GoogleGenAI | null = null;

function getAiClient() {
  if (!aiClientInstance) {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      console.warn("GEMINI_API_KEY is not defined in environment variables (or is empty).");
      return null;
    }
    
    // Debug log to help user verify the key (only shows first/last 4 chars)
    const maskedKey = apiKey.length > 8 
      ? `${apiKey.substring(0, 4)}...${apiKey.substring(apiKey.length - 4)}`
      : "****";
    console.log(`Initializing Gemini client with API Key: ${maskedKey} (Length: ${apiKey.length})`);

    aiClientInstance = new GoogleGenAI({ 
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });
  }
  return aiClientInstance;
}

// Persistent filesystem cache for hunting predictions
const CACHE_FILE = path.join(process.cwd(), 'predictions_cache.json');
let cache = new Map<string, { data: any, timestamp: number }>();

try {
  if (fs.existsSync(CACHE_FILE)) {
    const raw = fs.readFileSync(CACHE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    cache = new Map(Object.entries(parsed));
    console.log(`[Cache System] Cache di previsione caricato con successo da disco: ${cache.size} elementi.`);
  }
} catch (err) {
  console.error("[Cache System] Errore nel caricamento del file di cache delle previsioni:", err);
}

function saveCacheToDisk() {
  try {
    const obj = Object.fromEntries(cache.entries());
    fs.writeFileSync(CACHE_FILE, JSON.stringify(obj, null, 2), 'utf8');
  } catch (err) {
    console.error("[Cache System] Errore nel salvataggio della cache delle previsioni su disco:", err);
  }
}

const CACHE_TTL = 1000 * 60 * 60 * 24; // 24 hours for daily predictions

function getCached(key: string) {
  const cached = cache.get(key);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return cached.data;
  }
  return null;
}

function setCached(key: string, data: any) {
  cache.set(key, { data, timestamp: Date.now() });
  saveCacheToDisk();
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;
  app.set('trust proxy', 1);

  // Baseline security headers (keep iframe embeddable for preview)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // Proactively clear oversized or legacy database/password cookies sent by clients to permanently cure HTTP 431
  app.use((req, res, next) => {
    const rawCookie = req.headers.cookie;
    if (rawCookie) {
      const cookies = rawCookie.split(';');
      for (const c of cookies) {
        const eqIdx = c.indexOf('=');
        const name = (eqIdx !== -1 ? c.slice(0, eqIdx) : c).trim();
        if (!name) continue;
        const isSession = name === SESSION_COOKIE_NAME;
        if (
          name.startsWith('lake_db_') ||
          name.startsWith('lake_app_') ||
          name === 'lake_password' ||
          (!isSession && c.length > 200) ||
          (isSession && c.length > 1024)
        ) {
          res.clearCookie(name, { path: '/' });
          res.append('Set-Cookie', `${name}=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0; SameSite=Lax`);
        }
      }
    }
    next();
  });

  app.use(express.json({ limit: '2mb' }));

  // Auth extraction & CSRF origin protection helper
  async function resolveAuthSession(req: express.Request): Promise<{ session: AuthSessionPayload | null; viaCookieOnly: boolean }> {
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      const bearerToken = authHeader.slice(7).trim();
      const verified = verifySessionToken(bearerToken);
      if (verified) {
        return { session: verified, viaCookieOnly: false };
      }
    }
    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[SESSION_COOKIE_NAME];
    if (cookieToken) {
      const verified = verifySessionToken(cookieToken);
      if (verified) {
        return { session: verified, viaCookieOnly: true };
      }
    }
    return { session: null, viaCookieOnly: false };
  }

  function hasValidSameOrigin(req: express.Request): boolean {
    const origin = req.headers.origin;
    if (!origin) return true; // Same-origin navigations or direct non-browser fetches without Origin
    try {
      const originHost = new URL(String(origin)).host;
      const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
      return Boolean(expectedHost && originHost === expectedHost);
    } catch {
      return false;
    }
  }

  async function requireAuth(req: express.Request, res: express.Response, next: express.NextFunction) {
    try {
      const { session, viaCookieOnly } = await resolveAuthSession(req);
      if (!session) {
        return res.status(401).json({ error: "Autenticazione richiesta." });
      }
      if (viaCookieOnly && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !hasValidSameOrigin(req)) {
        return res.status(403).json({ error: "Origine richiesta non autorizzata." });
      }
      if (isFirebaseConfigured) {
        try {
          const liveUser = await restGetDoc('users', session.uid);
          if (!liveUser || (!liveUser.isActive && liveUser.role !== 'admin')) {
            return res.status(403).json({ error: "Account disattivato o non autorizzato." });
          }
          session.role = (liveUser.role as AuthSessionPayload['role']) || session.role;
        } catch (err) {
          console.warn("[Auth] Live user lookup failed:", err);
        }
      }
      req.authSession = session;
      req.authViaCookieOnly = viaCookieOnly;
      return next();
    } catch (err) {
      return next(err);
    }
  }

  async function requireAdmin(req: express.Request, res: express.Response, next: express.NextFunction) {
    await requireAuth(req, res, (err?: any) => {
      if (err) return next(err);
      if (res.headersSent) return;
      if (req.authSession?.role !== 'admin') {
        return res.status(403).json({ error: "Accesso riservato all'amministratore." });
      }
      return next();
    });
  }

  // Auto-restore PDF from Firestore if it is missing on disk
  const bootPdfPath = path.join(process.cwd(), 'public', 'regulation.pdf');
  if (!fs.existsSync(bootPdfPath)) {
    console.log("[Boot] PDF di regolamento non trovato su disco. Verifico ripristino da Firestore...");
    restorePdfFromFirestore(bootPdfPath).then((restored) => {
      if (restored) {
        console.log("[Boot] PDF ripristinato con successo da Firestore.");
      } else {
        console.log("[Boot] Nessun PDF di regolamento è presente su Firestore.");
      }
    }).catch(err => {
      console.error("[Boot] Errore durante il tentativo di ripristino del PDF:", err);
    });
  } else {
    console.log("[Boot] PDF di regolamento già presente su disco.");
  }

  // Idempotently seed historical hunting seasons harvest archives into Firestore if absent
  if (isFirebaseConfigured) {
    (async () => {
      const historicalSeeds = [
        {
          seasonKey: '2025/2026',
          idPrefix: 'hist_2025_2026_',
          markerDocId: 'seed_2025_2026',
          seasonStart: '2025-09-21',
          seasonEnd: '2026-01-31',
          items: SEASON_2025_2026_HARVESTS
        },
        {
          seasonKey: '2024/2025',
          idPrefix: 'hist_2024_2025_',
          markerDocId: 'seed_2024_2025',
          seasonStart: '2024-09-15',
          seasonEnd: '2025-01-30',
          items: SEASON_2024_2025_HARVESTS
        },
        {
          seasonKey: '2023/2024',
          idPrefix: 'hist_2023_2024_',
          markerDocId: 'seed_2023_2024',
          seasonStart: '2023-09-17',
          seasonEnd: '2024-01-31',
          items: SEASON_2023_2024_HARVESTS
        },
        {
          seasonKey: '2022/2023',
          idPrefix: 'hist_2022_2023_',
          markerDocId: 'seed_2022_2023',
          seasonStart: '2022-09-18',
          seasonEnd: '2023-01-30',
          items: SEASON_2022_2023_HARVESTS
        },
        {
          seasonKey: '2016/2017',
          idPrefix: 'hist_2016_2017_',
          markerDocId: 'seed_2016_2017_v2',
          seasonStart: '2016-09-18',
          seasonEnd: '2017-01-30',
          items: SEASON_2016_2017_HARVESTS
        }
      ];

      try {
        let existingIds: Set<string> | null = null;
        for (const seed of historicalSeeds) {
          const marker = await restGetDoc('settings', seed.markerDocId);
          if (marker) continue;

          if (!existingIds) {
            const existingHarvests = await restListCollection('harvests');
            existingIds = new Set(existingHarvests.map(h => String(h.id || '')));
          }
          const missingItems = seed.items.filter(item => !existingIds!.has(item.id));
          if (missingItems.length > 0) {
            console.log(`[Boot] Registrazione archivio abbattimenti stagione ${seed.seasonKey} (${missingItems.length}/${seed.items.length} record mancanti)...`);
            for (let i = 0; i < missingItems.length; i += 5) {
              const chunk = missingItems.slice(i, i + 5);
              await Promise.all(
                chunk.map(async (item) => {
                  const payload = {
                    date: item.date,
                    species: item.species,
                    count: item.count,
                    hunterUid: '',
                    hunterName: ''
                  };
                  try {
                    await restSetDoc('harvests', item.id, payload);
                  } catch {
                    await new Promise(r => setTimeout(r, 300));
                    await restSetDoc('harvests', item.id, payload);
                  }
                  existingIds!.add(item.id);
                })
              );
              if (i + 5 < missingItems.length) {
                await new Promise(r => setTimeout(r, 80));
              }
            }
            console.log(`[Boot] Archivio stagione ${seed.seasonKey} salvato con successo su Firestore.`);
          }
          await restSetDoc('settings', seed.markerDocId, {
            seasonStart: seed.seasonStart,
            seasonEnd: seed.seasonEnd
          });
        }
      } catch (err) {
        console.warn("[Boot] Errore durante la verifica/salvataggio archivi storici:", err);
      }
    })();
  }

  // API Routes
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  const SERVER_START_TIME = Date.now();
  let APP_VERSION = "1.0.0";
  try {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, "package.json"), "utf8"));
    APP_VERSION = pkg.version || "1.0.0";
  } catch (e) {}

  app.get("/api/version", (_req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.json({
      status: "ok",
      version: APP_VERSION,
      buildTime: SERVER_START_TIME,
      timestamp: Date.now()
    });
  });

  // Authentication Routes
  app.get("/api/auth/status", async (_req, res) => {
    if (!isFirebaseConfigured) {
      return res.json({ firebaseConfigured: false, adminNeedsSetup: false });
    }
    try {
      const users = await restListCollection('users');
      const adminUser = users.find(u =>
        String(u.email || '').trim().toLowerCase() === PRIMARY_ADMIN_EMAIL ||
        u.role === 'admin'
      );
      const hasEnvAdminPass = Boolean((process.env.ADMIN_PASSWORD || '').trim());
      const adminHasPassword = Boolean(adminUser && ((adminUser.passwordHash && String(adminUser.passwordHash).length > 0) || (adminUser.password && String(adminUser.password).length > 0)));
      return res.json({
        firebaseConfigured: true,
        adminNeedsSetup: !adminHasPassword && !hasEnvAdminPass
      });
    } catch (err) {
      console.error("[Auth Status] Error:", err);
      return res.json({ firebaseConfigured: true, adminNeedsSetup: false });
    }
  });

  app.post("/api/auth/login", async (req, res) => {
    const clientIp = req.ip || 'unknown';
    const { username, password, rememberMe } = req.body || {};
    const cleanUser = String(username || '').trim().toLowerCase();
    const rawPass = typeof password === 'string' ? password : '';
    const cleanPass = rawPass.trim();

    if (!cleanUser || !cleanPass) {
      return res.status(400).json({ error: "Inserisci nome utente e password." });
    }

    if (!checkRateLimit(`login:${clientIp}:${cleanUser}`, 15, 15 * 60 * 1000)) {
      return res.status(429).json({ error: "Troppi tentativi di accesso. Riprova tra qualche minuto." });
    }

    if (!isFirebaseConfigured) {
      return res.status(503).json({ error: "FIREBASE_NOT_CONFIGURED" });
    }

    try {
      const users = await restListCollection('users');
      const matched = users.find(u =>
        (u.username && String(u.username).trim().toLowerCase() === cleanUser) ||
        (u.email && String(u.email).trim().toLowerCase() === cleanUser) ||
        (u.displayName && String(u.displayName).trim().toLowerCase() === cleanUser)
      );

      if (!matched) {
        return res.status(401).json({ error: "Credenziali non valide: utente non trovato." });
      }

      const isAdmin = String(matched.email || '').trim().toLowerCase() === PRIMARY_ADMIN_EMAIL || matched.role === 'admin';
      const hasStoredHash = Boolean(matched.passwordHash && String(matched.passwordHash).startsWith('scrypt:'));
      const legacyPlain = typeof matched.password === 'string' ? matched.password : '';
      const envAdminPass = (process.env.ADMIN_PASSWORD || '').trim();

      let authenticated = false;
      let needsHashUpgrade = false;
      let passwordForHash = rawPass;

      if (hasStoredHash) {
        authenticated = verifyPasswordHash(rawPass, matched.passwordHash) || verifyPasswordHash(cleanPass, matched.passwordHash);
        // Edge fallback: if an existing user also still had a legacy plaintext field matching case-insensitively before full wipe
        if (!authenticated && legacyPlain) {
          authenticated =
            safeStringEqual(legacyPlain, rawPass) ||
            safeStringEqual(legacyPlain.trim().toLowerCase(), cleanPass.toLowerCase());
          if (authenticated) {
            needsHashUpgrade = true;
            passwordForHash = legacyPlain.trim() || cleanPass;
          }
        }
      } else if (legacyPlain) {
        authenticated =
          safeStringEqual(legacyPlain, rawPass) ||
          safeStringEqual(legacyPlain, cleanPass) ||
          safeStringEqual(legacyPlain.trim().toLowerCase(), cleanPass.toLowerCase());
        if (authenticated) {
          needsHashUpgrade = true;
          passwordForHash = legacyPlain.trim() || cleanPass;
        }
      } else if (isAdmin && envAdminPass) {
        authenticated = safeStringEqual(envAdminPass, rawPass) || safeStringEqual(envAdminPass, cleanPass);
        if (authenticated) {
          needsHashUpgrade = true;
          passwordForHash = envAdminPass;
        }
      }

      if (!authenticated) {
        return res.status(401).json({ error: "Password non corretta." });
      }

      if (!matched.isActive && !isAdmin) {
        return res.status(403).json({ error: "Account non ancora attivato dall'amministratore." });
      }

      // Transparent zero-disruption security upgrade: replace plaintext password with scrypt hash
      if (needsHashUpgrade) {
        try {
          const newHash = hashPassword(passwordForHash);
          const patchPayload: Record<string, any> = {
            passwordHash: newHash,
            password: ''
          };
          if (isAdmin && !matched.isActive) patchPayload.isActive = true;
          if (isAdmin && matched.role !== 'admin') patchPayload.role = 'admin';
          await restPatchFields('users', matched.id || matched.uid, patchPayload);
          matched.passwordHash = newHash;
          matched.password = '';
        } catch (upgradeErr) {
          console.warn("[Auth] Legacy password hash upgrade failed (login still allowed):", upgradeErr);
        }
      }

      const role = (isAdmin ? 'admin' : matched.role || 'quotista') as AuthSessionPayload['role'];
      const ttl = rememberMe === false ? 60 * 60 * 24 : 60 * 60 * 24 * 30;
      const token = signSessionToken({ uid: matched.uid, email: matched.email || '', role }, ttl);
      setSessionCookie(req, res, token, ttl);

      return res.json({
        token,
        user: sanitizeUserRecord({ ...matched, role, isActive: isAdmin ? true : matched.isActive })
      });
    } catch (err: any) {
      console.error("[Auth Login] Error:", err);
      return res.status(500).json({ error: "Errore interno durante l'autenticazione." });
    }
  });

  // Dev/fallback helper ONLY when Firebase is not configured in env
  app.post("/api/auth/local-login", (req, res) => {
    if (isFirebaseConfigured) {
      return res.status(404).json({ error: "Not available in Firebase mode." });
    }
    const { uid, email, role, isActive, password, storedPasswordHash, storedLegacyPassword, rememberMe } = req.body || {};
    const rawPass = typeof password === 'string' ? password : '';
    const cleanPass = rawPass.trim();
    if (!uid || !cleanPass) {
      return res.status(400).json({ error: "Credenziali non valide." });
    }

    let ok = false;
    let upgradedHash: string | undefined;
    if (storedPasswordHash && String(storedPasswordHash).startsWith('scrypt:')) {
      ok = verifyPasswordHash(rawPass, storedPasswordHash) || verifyPasswordHash(cleanPass, storedPasswordHash);
    } else if (typeof storedLegacyPassword === 'string' && storedLegacyPassword.length > 0) {
      ok =
        safeStringEqual(storedLegacyPassword, rawPass) ||
        safeStringEqual(storedLegacyPassword, cleanPass) ||
        safeStringEqual(storedLegacyPassword.trim().toLowerCase(), cleanPass.toLowerCase());
      if (ok) {
        upgradedHash = hashPassword(storedLegacyPassword.trim() || cleanPass);
      }
    }

    if (!ok) {
      return res.status(401).json({ error: "Password non corretta." });
    }
    if (!isActive && role !== 'admin') {
      return res.status(403).json({ error: "Account non ancora attivato dall'amministratore." });
    }

    const normalizedRole = (role === 'admin' || role === 'socio' ? role : 'quotista') as AuthSessionPayload['role'];
    const ttl = rememberMe === false ? 60 * 60 * 24 : 60 * 60 * 24 * 30;
    const token = signSessionToken({ uid: String(uid), email: String(email || ''), role: normalizedRole }, ttl);
    setSessionCookie(req, res, token, ttl);
    return res.json({ token, upgradedHash });
  });

  app.post("/api/auth/scrypt-hash", async (req, res) => {
    const { session } = await resolveAuthSession(req);
    const { password, isBootstrap } = req.body || {};
    if (typeof password !== 'string' || password.trim().length < 4 || password.length > 128) {
      return res.status(400).json({ error: "Password non valida (minimo 4 caratteri)." });
    }
    if (!session) {
      if (isFirebaseConfigured || !isBootstrap) {
        return res.status(401).json({ error: "Autenticazione richiesta." });
      }
    }
    return res.json({ passwordHash: hashPassword(password.trim()) });
  });

  app.post("/api/auth/claim-admin", async (req, res) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(`claim:${clientIp}`, 10, 15 * 60 * 1000)) {
      return res.status(429).json({ error: "Troppi tentativi. Riprova più tardi." });
    }
    const { email, password } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPass = typeof password === 'string' ? password.trim() : '';

    if (cleanEmail !== PRIMARY_ADMIN_EMAIL) {
      return res.status(403).json({ error: "Solo l'account amministratore principale può essere configurato." });
    }
    if (cleanPass.length < 6 || cleanPass.length > 128) {
      return res.status(400).json({ error: "La password deve contenere almeno 6 caratteri." });
    }
    if (!isFirebaseConfigured) {
      const passwordHash = hashPassword(cleanPass);
      const token = signSessionToken({ uid: 'admin-id', email: PRIMARY_ADMIN_EMAIL, role: 'admin' });
      setSessionCookie(req, res, token);
      return res.json({ token, passwordHash });
    }

    try {
      const users = await restListCollection('users');
      const existingAdmin = users.find(u =>
        String(u.email || '').trim().toLowerCase() === PRIMARY_ADMIN_EMAIL ||
        u.role === 'admin'
      );
      const hasEnvAdminPass = Boolean((process.env.ADMIN_PASSWORD || '').trim());
      const alreadyHasPassword = Boolean(existingAdmin && ((existingAdmin.passwordHash && String(existingAdmin.passwordHash).length > 0) || (existingAdmin.password && String(existingAdmin.password).length > 0)));
      if (alreadyHasPassword || hasEnvAdminPass) {
        return res.status(409).json({ error: "L'amministratore è già configurato." });
      }

      const passwordHash = hashPassword(cleanPass);
      const uid = existingAdmin?.uid || existingAdmin?.id || 'admin-id';
      if (existingAdmin) {
        await restPatchFields('users', uid, {
          passwordHash,
          password: '',
          isActive: true,
          role: 'admin',
          email: PRIMARY_ADMIN_EMAIL,
          username: existingAdmin.username || PRIMARY_ADMIN_EMAIL
        });
      } else {
        await restSetDoc('users', uid, {
          uid,
          email: PRIMARY_ADMIN_EMAIL,
          username: PRIMARY_ADMIN_EMAIL,
          password: '',
          passwordHash,
          displayName: 'Stefano',
          role: 'admin',
          isActive: true,
          assignedDaysOfWeek: [],
          seasonalQuota: 0
        });
      }

      const fresh = await restGetDoc('users', uid);
      const token = signSessionToken({ uid, email: PRIMARY_ADMIN_EMAIL, role: 'admin' });
      setSessionCookie(req, res, token);
      return res.json({ token, user: sanitizeUserRecord(fresh || { uid, email: PRIMARY_ADMIN_EMAIL, displayName: 'Stefano', role: 'admin', isActive: true }) });
    } catch (err) {
      console.error("[Claim Admin] Error:", err);
      return res.status(500).json({ error: "Errore durante la configurazione dell'amministratore." });
    }
  });

  app.post("/api/auth/firebase", async (req, res) => {
    if (!isFirebaseConfigured) {
      return res.status(503).json({ error: "Firebase non configurato." });
    }
    const { idToken } = req.body || {};
    if (!idToken || typeof idToken !== 'string') {
      return res.status(400).json({ error: "Token Firebase mancante." });
    }

    try {
      const lookupRes = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_API_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken })
      });
      if (!lookupRes.ok) {
        return res.status(401).json({ error: "Token Firebase non valido." });
      }
      const lookupData = await lookupRes.json();
      const fbUser = lookupData?.users?.[0];
      if (!fbUser || !fbUser.localId) {
        return res.status(401).json({ error: "Utente Firebase non trovato." });
      }

      const uid = String(fbUser.localId);
      const email = String(fbUser.email || '').trim().toLowerCase();
      const isPrimaryAdmin = email === PRIMARY_ADMIN_EMAIL;

      let userDoc = await restGetDoc('users', uid);
      if (!userDoc) {
        const newProfile = {
          uid,
          email: fbUser.email || '',
          username: fbUser.email || uid,
          displayName: fbUser.displayName || (isPrimaryAdmin ? 'Stefano' : 'Utente'),
          role: isPrimaryAdmin ? 'admin' : 'quotista',
          isActive: isPrimaryAdmin,
          assignedDaysOfWeek: [],
          seasonalQuota: 0
        };
        await restSetDoc('users', uid, newProfile);
        userDoc = newProfile;
      } else if (isPrimaryAdmin && (!userDoc.isActive || userDoc.role !== 'admin')) {
        await restPatchFields('users', uid, { isActive: true, role: 'admin' });
        userDoc.isActive = true;
        userDoc.role = 'admin';
      }

      const role = (isPrimaryAdmin ? 'admin' : userDoc.role || 'quotista') as AuthSessionPayload['role'];
      if (!userDoc.isActive && role !== 'admin') {
        return res.status(403).json({ error: "Account in attesa di attivazione da parte dell'amministratore.", user: sanitizeUserRecord(userDoc) });
      }

      const token = signSessionToken({ uid, email: userDoc.email || email, role });
      setSessionCookie(req, res, token);
      return res.json({ token, user: sanitizeUserRecord(userDoc) });
    } catch (err) {
      console.error("[Auth Firebase] Error:", err);
      return res.status(500).json({ error: "Errore verifica sessione Google." });
    }
  });

  app.get("/api/auth/me", async (req, res) => {
    const { session } = await resolveAuthSession(req);
    if (!session) {
      return res.status(401).json({ error: "Sessione non attiva." });
    }
    if (!isFirebaseConfigured) {
      const freshToken = signSessionToken({ uid: session.uid, email: session.email, role: session.role });
      setSessionCookie(req, res, freshToken);
      return res.json({
        token: freshToken,
        user: { uid: session.uid, email: session.email, role: session.role, isActive: true }
      });
    }
    try {
      const docData = await restGetDoc('users', session.uid);
      if (!docData) {
        clearSessionCookie(req, res);
        return res.status(401).json({ error: "Utente non più esistente." });
      }
      const isPrimaryAdmin = String(docData.email || '').trim().toLowerCase() === PRIMARY_ADMIN_EMAIL;
      const role = (isPrimaryAdmin ? 'admin' : docData.role || 'quotista') as AuthSessionPayload['role'];
      if (!docData.isActive && role !== 'admin') {
        clearSessionCookie(req, res);
        return res.status(403).json({ error: "Account disattivato." });
      }
      const freshToken = signSessionToken({ uid: session.uid, email: docData.email || session.email, role });
      setSessionCookie(req, res, freshToken);
      return res.json({ token: freshToken, user: sanitizeUserRecord({ ...docData, role }) });
    } catch (err) {
      console.error("[Auth Me] Error:", err);
      return res.status(500).json({ error: "Impossibile verificare la sessione." });
    }
  });

  app.post("/api/auth/logout", (req, res) => {
    clearSessionCookie(req, res);
    res.json({ success: true });
  });

  app.post("/api/auth/set-password", requireAuth, async (req, res) => {
    const session = req.authSession!;
    const { targetUid, newPassword } = req.body || {};
    const uid = String(targetUid || session.uid || '').trim();
    const pass = typeof newPassword === 'string' ? newPassword.trim() : '';

    if (!uid) {
      return res.status(400).json({ error: "ID utente non specificato." });
    }
    if (session.role !== 'admin' && session.uid !== uid) {
      return res.status(403).json({ error: "Non autorizzato a modificare la password di un altro utente." });
    }
    if (pass.length < 4 || pass.length > 128) {
      return res.status(400).json({ error: "La password deve essere compresa tra 4 e 128 caratteri." });
    }

    const passwordHash = hashPassword(pass);
    if (!isFirebaseConfigured) {
      return res.json({ success: true, passwordHash });
    }

    try {
      await restPatchFields('users', uid, { passwordHash, password: '' });
      return res.json({ success: true });
    } catch (err) {
      console.error("[Set Password] Error:", err);
      return res.status(500).json({ error: "Impossibile aggiornare la password." });
    }
  });

  app.get("/api/weather", requireAuth, async (req, res) => {
    const latNum = Number(req.query.latitude);
    const lonNum = Number(req.query.longitude);
    if (!Number.isFinite(latNum) || !Number.isFinite(lonNum) || latNum < -90 || latNum > 90 || lonNum < -180 || lonNum > 180) {
      return res.status(400).json({ error: "Invalid coordinates" });
    }

    const fetchForecast = async () => {
      const qs = new URLSearchParams({
        latitude: latNum.toFixed(6),
        longitude: lonNum.toFixed(6),
        hourly: "temperature_2m,precipitation_probability,precipitation,wind_speed_10m,wind_direction_10m,weather_code",
        daily: "weather_code,temperature_2m_max,temperature_2m_min,wind_speed_10m_max,wind_direction_10m_dominant,precipitation_probability_max,precipitation_sum,sunrise,sunset",
        forecast_days: "14",
        timezone: "auto"
      });
      const url = `https://api.open-meteo.com/v1/forecast?${qs.toString()}`;
      const response = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } });
      if (!response.ok) throw new Error(`Status ${response.status}`);
      return await response.json();
    };

    try {
      // Try fetching with 1 retry
      let data;
      try {
        data = await fetchForecast();
      } catch (err) {
        console.warn("Weather primary fetch failed, retrying...", err);
        await new Promise(resolve => setTimeout(resolve, 1000));
        data = await fetchForecast();
      }
      res.json(data);
    } catch (error) {
      console.warn("Weather API fallback triggered due to:", error);
      
      // Generate robust mock Open-Meteo structure for 14 days
      const daysCount = 14;
      const dailyTimes: string[] = [];
      const dailyMax: number[] = [];
      const dailyMin: number[] = [];
      const dailyCode: number[] = [];
      const dailyWindMax: number[] = [];
      const dailyWindDir: number[] = [];
      const dailyRainProb: number[] = [];
      const dailyRainSum: number[] = [];

      const hourlyTimes: string[] = [];
      const hourlyTemp: number[] = [];
      const hourlyRainProb: number[] = [];
      const hourlyRain: number[] = [];
      const hourlyWindSpeed: number[] = [];
      const hourlyWindDir: number[] = [];
      const hourlyCode: number[] = [];

      const now = new Date();
      for (let i = 0; i < daysCount; i++) {
        const d = new Date(now);
        d.setDate(d.getDate() + i);
        dailyTimes.push(d.toISOString().split('T')[0]);
        dailyMax.push(22 + Math.sin(i) * 3);
        dailyMin.push(12 + Math.cos(i) * 2);
        dailyCode.push(i % 3 === 0 ? 61 : 0);
        dailyWindMax.push(15);
        dailyWindDir.push(180);
        dailyRainProb.push(i % 3 === 0 ? 60 : 10);
        dailyRainSum.push(i % 3 === 0 ? 4.5 : 0);

        for (let h = 0; h < 24; h++) {
          const hd = new Date(d);
          hd.setHours(h, 0, 0, 0);
          hourlyTimes.push(hd.toISOString());
          hourlyTemp.push(15 + Math.sin((h / 24) * Math.PI * 2) * 6);
          hourlyRainProb.push(i % 3 === 0 ? 50 : 5);
          hourlyRain.push(i % 3 === 0 ? 0.2 : 0);
          hourlyWindSpeed.push(12);
          hourlyWindDir.push(180);
          hourlyCode.push(i % 3 === 0 ? 61 : 0);
        }
      }

      res.json({
        daily: {
          time: dailyTimes,
          temperature_2m_max: dailyMax,
          temperature_2m_min: dailyMin,
          weather_code: dailyCode,
          wind_speed_10m_max: dailyWindMax,
          wind_direction_10m_dominant: dailyWindDir,
          precipitation_probability_max: dailyRainProb,
          precipitation_sum: dailyRainSum
        },
        hourly: {
          time: hourlyTimes,
          temperature_2m: hourlyTemp,
          precipitation_probability: hourlyRainProb,
          precipitation: hourlyRain,
          wind_speed_10m: hourlyWindSpeed,
          wind_direction_10m: hourlyWindDir,
          weather_code: hourlyCode
        }
      });
    }
  });

  app.post("/api/ai/hunt-prediction", requireAuth, async (req, res) => {
    if (req.authSession?.role !== 'admin' && req.authSession?.role !== 'socio') {
      return res.status(403).json({ error: "Funzionalità riservata a Soci e Amministratori." });
    }
    const { weatherSummary } = req.body || {};
    if (!Array.isArray(weatherSummary) || weatherSummary.length === 0 || weatherSummary.length > 14) {
      return res.status(400).json({ error: "Dati meteo non validi." });
    }
    const client = getAiClient();
    if (!client) return res.status(500).json({ error: "AI capability non configurata sul server. Verificare GEMINI_API_KEY nei secret." });

    const cacheKey = `hunt_${JSON.stringify(weatherSummary)}`;
    const cached = getCached(cacheKey);
    if (cached && (cached.days || Array.isArray(cached))) {
      return res.json(cached);
    }

    try {
      const response = await client.models.generateContent({
        model: "gemini-3.6-flash",
        contents: `Analizza i seguenti dati meteo per le prossime giornate di caccia alle anatre in Italia: ${JSON.stringify(weatherSummary)}.
Fornisci per ciascuna data una percentuale di probabilità di caccia favorevole (0-100%), un'etichetta (es. "Ottima", "Buona", "Discreta", "Bassa") e una motivazione sintetica basata su vento, temperatura e pioggia. Fornisci anche una sintesi complessiva dell'analisi.`,
        config: {
          systemInstruction: "Sei un esperto ornitologo e cacciatore di acquatici in Italia. Analizza meteo e fattori migratori con precisione. Restituisci un oggetto JSON valido.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              prediction: { 
                type: Type.STRING, 
                description: "Sintesi complessiva dell'analisi meteo e del passo degli acquatici" 
              },
              days: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    date: { type: Type.STRING, description: "Data nel formato YYYY-MM-DD" },
                    probability: { type: Type.NUMBER, description: "Probabilità percentuale di caccia favorevole da 0 a 100" },
                    label: { type: Type.STRING, description: "Etichetta della giornata (es. 'Ottima', 'Buona', 'Discreta', 'Bassa')" },
                    reason: { type: Type.STRING, description: "Spiegazione sintetica dei fattori meteo e migratori" }
                  },
                  required: ["date", "probability", "label", "reason"]
                }
              }
            },
            required: ["prediction", "days"]
          }
        }
      });
      const text = response.text;
      if (!text) throw new Error("Risposta vuota dall'IA");
      const result = JSON.parse(text);
      setCached(cacheKey, result);
      res.json(result);
    } catch (error: any) {
      console.error("AI Hunt Prediction error:", error);
      res.status(500).json({ error: error.message || "Errore durante l'elaborazione della previsione" });
    }
  });

  app.post("/api/ai/recipe-search", requireAuth, async (req, res) => {
    const { query, recipes } = req.body || {};
    if (typeof query !== 'string' || query.trim().length === 0 || query.length > 300 || !Array.isArray(recipes)) {
      return res.status(400).json({ error: "Parametri di ricerca non validi." });
    }
    const client = getAiClient();
    if (!client) return res.status(500).json({ error: "AI capability non configurata." });

    try {
      const response = await client.models.generateContent({
        model: "gemini-3.6-flash",
        contents: `Quali di queste ricette corrispondono meglio alla ricerca "${query}"?
Ricette disponibili: ${JSON.stringify(recipes)}
Restituisci un array JSON di stringhe contenente solo gli ID delle ricette rilevanti.`,
        config: {
          systemInstruction: "Sei uno chef ed esperto culinario. Restituisci SOLO un array di stringhe JSON con gli ID delle ricette pertinenti.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: { type: Type.STRING }
          }
        }
      });
      const text = response.text;
      if (!text) throw new Error("Risposta vuota da AI");
      res.json(JSON.parse(text));
    } catch (error: any) {
      console.error("AI recipe search error:", error);
      res.status(500).json({ error: error.message || "Failed to search recipes" });
    }
  });

  app.post("/api/ai/recipe-generate", requireAuth, async (req, res) => {
    const { prompt } = req.body || {};
    if (typeof prompt !== 'string' || prompt.trim().length === 0 || prompt.length > 1000) {
      return res.status(400).json({ error: "Richiesta ricetta non valida." });
    }
    const client = getAiClient();
    if (!client) return res.status(500).json({ error: "AI capability non configurata." });

    try {
      const response = await client.models.generateContent({
        model: "gemini-3.6-flash",
        contents: `Crea una ricetta completa di selvaggina o cucina tradizionale basata su questa richiesta: "${prompt}".`,
        config: {
          systemInstruction: "Sei un grande Chef stellato specializzato in cucina di selvaggina tradizionale e moderna. Restituisci un oggetto JSON con i dettagli della ricetta.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              description: { type: Type.STRING },
              category: { type: Type.STRING, description: "Una tra: 'Cinghiale', 'Anatra', 'Beccaccia', 'Fagiano', 'Lepre', 'Altro'" },
              courseType: { type: Type.STRING, description: "Una tra: 'Antipasto', 'Primo', 'Secondo', 'Altro'" },
              ingredients: {
                type: Type.ARRAY,
                items: { type: Type.STRING }
              },
              instructions: { type: Type.STRING }
            },
            required: ["title", "description", "category", "courseType", "ingredients", "instructions"]
          }
        }
      });
      const text = response.text;
      if (!text) throw new Error("Risposta vuota da AI");
      res.json(JSON.parse(text));
    } catch (error: any) {
      console.error("AI recipe generate error:", error);
      res.status(500).json({ error: error.message || "Failed to generate recipe" });
    }
  });
  app.get("/logo_lago.png", async (req, res, next) => {
    const logoPath = path.join(process.cwd(), 'public', 'logo_lago.png');
    if (!fs.existsSync(logoPath)) {
      await restoreLogoFromFirestore(logoPath);
    }
    next();
  });

  app.get("/api/admin/check-logo", requireAdmin, async (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    const logoPath = path.join(process.cwd(), 'public', 'logo_lago.png');
    let exists = fs.existsSync(logoPath);
    if (!exists) {
      exists = await restoreLogoFromFirestore(logoPath);
    }
    const size = exists ? fs.statSync(logoPath).size : 0;
    res.json({ exists, name: 'logo_lago.png', size });
  });

  app.post("/api/admin/upload-logo", requireAdmin, uploadLogo.single('logo'), async (req, res) => {
    try {
      const logoPath = path.join(process.cwd(), 'public', 'logo_lago.png');
      if (fs.existsSync(logoPath)) {
        await saveLogoToFirestore(logoPath);
      }
      res.json({ success: true, timestamp: Date.now() });
    } catch (err: any) {
      console.error("Errore salvataggio Logo su Firestore:", err);
      res.status(500).json({ error: `Caricamento logo fallito nel backup cloud: ${err.message}` });
    }
  });

  // Admin / Regulation API
  app.get("/api/regulation/download", requireAuth, async (req, res) => {
    const pdfPath = path.join(process.cwd(), 'public', 'regulation.pdf');
    let exists = fs.existsSync(pdfPath);
    if (!exists) {
      exists = await restorePdfFromFirestore(pdfPath);
    }
    if (!exists) {
      return res.status(404).send("File non trovato. Carica prima il calendario venatorio.");
    }
    res.download(pdfPath, "regulation.pdf");
  });

  app.get("/api/admin/check-regulation", requireAuth, async (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    const pdfPath = path.join(process.cwd(), 'public', 'regulation.pdf');
    let exists = fs.existsSync(pdfPath);
    if (!exists) {
      exists = await restorePdfFromFirestore(pdfPath);
    }
    const size = exists ? fs.statSync(pdfPath).size : 0;
    res.json({ exists, name: 'regulation.pdf', size });
  });
  
  app.delete("/api/admin/delete-regulation", requireAdmin, async (req, res) => {
    const pdfPath = path.join(process.cwd(), 'public', 'regulation.pdf');
    if (fs.existsSync(pdfPath)) fs.unlinkSync(pdfPath);
    await deletePdfFromFirestore();
    res.json({ success: true });
  });
  
  app.post("/api/admin/upload-regulation", requireAdmin, uploadPdf.single('pdf'), async (req, res) => {
    try {
      const pdfPath = path.join(process.cwd(), 'public', 'regulation.pdf');
      if (fs.existsSync(pdfPath)) {
        await savePdfToFirestore(pdfPath);
      }
      res.json({ success: true });
    } catch (err: any) {
      console.error("Errore salvataggio PDF su Firestore:", err);
      res.status(500).json({ error: `Caricamento fallito nel backup cloud: ${err.message}` });
    }
  });

  app.post("/api/admin/extract-limits", requireAdmin, async (req, res) => {
    const pdfPath = path.join(process.cwd(), 'public', 'regulation.pdf');
    if (!fs.existsSync(pdfPath)) {
      await restorePdfFromFirestore(pdfPath);
    }
    if (!fs.existsSync(pdfPath)) return res.status(404).json({ error: "PDF non trovato. Carica prima il calendario venatorio." });
    
    const client = getAiClient();
    if (!client) return res.status(500).json({ error: "AI not configured" });

    try {
      const dataBuffer = fs.readFileSync(pdfPath);
      const geminiResponse = await client.models.generateContent({
        model: "gemini-3.6-flash",
        contents: {
          parts: [
            { inlineData: { data: dataBuffer.toString("base64"), mimeType: "application/pdf" } },
            { text: "Analizza il calendario venatorio allegato ed estrai i limiti di carniere (giornaliero e stagionale) per ogni specie cacciabile, il periodo di caccia e eventuali note. Restituisci una lista di oggetti JSON." }
          ]
        },
        config: {
          systemInstruction: "Sei un assistente esperto in normativa venatoria italiana. Estrai i dati con precisione. Se un limite non è specificato, usa 0. Il campo 'species' deve essere il nome comune dell'animale (es. 'Allodola', non 'Allodola (Alauda arvensis)'). Non duplicare le specie nel report finale. Il campo 'huntingPeriod' deve indicare l'intervallo di date includendo l'anno se presente nel testo (es. '01/09/2024 - 31/01/2025').",
          responseMimeType: "application/json",
          responseSchema: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                species: { type: "STRING" },
                dailyLimit: { type: "NUMBER" },
                seasonalLimit: { type: "NUMBER" },
                huntingPeriod: { type: "STRING" },
                notes: { type: "STRING" }
              },
              required: ["species", "dailyLimit", "seasonalLimit"]
            }
          }
        }
      });
      
      const text = geminiResponse.text;
      if (!text) throw new Error("Empty response from AI");
      
      res.json(JSON.parse(text));
    } catch (error: any) {
      console.error("PDF Analysis failed:", error);
      res.status(500).json({ error: `Analisi PDF fallita: ${error.message}` });
    }
  });

  app.post("/api/admin/extract-hunting-times", requireAdmin, async (req, res) => {
    const pdfPath = path.join(process.cwd(), 'public', 'regulation.pdf');
    if (!fs.existsSync(pdfPath)) {
      await restorePdfFromFirestore(pdfPath);
    }
    if (!fs.existsSync(pdfPath)) return res.status(404).json({ error: "PDF non trovato. Carica prima il calendario venatorio." });
    
    const client = getAiClient();
    if (!client) return res.status(500).json({ error: "AI not configured" });

    const { seasonStart, seasonEnd } = req.body || {};

    try {
      const dataBuffer = fs.readFileSync(pdfPath);
      const geminiResponse = await client.models.generateContent({
        model: "gemini-3.6-flash",
        contents: {
          parts: [
            { inlineData: { data: dataBuffer.toString("base64"), mimeType: "application/pdf" } },
            { text: `Analizza l'allegato ed estrai gli orari della giornata venatoria (periodi di date e orario di inizio / fine caccia).
Gli orari cambiano tipicamente di quindicina in quindicina o mese per mese (es. dal 1 settembre al 15 settembre dalle 05:45 alle 19:15, ecc.).
La stagione corrente inizia il ${seasonStart || '2024-09-01'} e termina il ${seasonEnd || '2025-01-31'}. Usa questi anni come riferimento per determinare correttamente le date d'inizio (startDate) e fine (endDate) di ciascun periodo. Ad esempio, se un periodo va dal 1 Gennaio al 15 Gennaio, l'anno sarà quello di fine stagione (es. 2025).` }
          ]
        },
        config: {
          systemInstruction: "Sei un assistente esperto in normativa venatoria italiana. Estrai tutte le fasce orarie e i periodi definiti per la caccia nel laghetto o calendario venatorio con la massima precisione. Assicurati che startDate e endDate siano esclusivamente in formato YYYY-MM-DD. Assicurati che startTime e endTime siano in formato HH:MM.",
          responseMimeType: "application/json",
          responseSchema: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                startDate: { type: "STRING" },
                endDate: { type: "STRING" },
                startTime: { type: "STRING" },
                endTime: { type: "STRING" }
              },
              required: ["startDate", "endDate", "startTime", "endTime"]
            }
          }
        }
      });
      
      const text = geminiResponse.text;
      if (!text) throw new Error("Empty response from AI");
      
      res.json(JSON.parse(text));
    } catch (error: any) {
      console.error("PDF Hunting Times Analysis failed:", error);
      res.status(500).json({ error: `Analisi orari da PDF fallita: ${error.message}` });
    }
  });

  app.post("/api/admin/extract-regulation-summary", requireAdmin, async (req, res) => {
    const pdfPath = path.join(process.cwd(), 'public', 'regulation.pdf');
    if (!fs.existsSync(pdfPath)) {
      await restorePdfFromFirestore(pdfPath);
    }
    if (!fs.existsSync(pdfPath)) return res.status(404).json({ error: "PDF non trovato. Carica prima il calendario venatorio." });
    
    const client = getAiClient();
    if (!client) return res.status(500).json({ error: "AI not configured" });

    try {
      const dataBuffer = fs.readFileSync(pdfPath);
      const geminiResponse = await client.models.generateContent({
        model: "gemini-3.6-flash",
        contents: {
          parts: [
            { inlineData: { data: dataBuffer.toString("base64"), mimeType: "application/pdf" } },
            { text: "Analizza il calendario venatorio allegato ed estrai i punti salienti per un riassunto esaustivo ma compatto. Fornisci un set di regole di comportamento, date e periodi importanti, limiti carniere o specie, e informazioni generali." }
          ]
        },
        config: {
          systemInstruction: "Sei un assistente esperto in normativa venatoria italiana. Estrai le informazioni in modo schematico, chiaro e sintetico per facilitarne la consultazione rapidissima su mobile da parte dei cacciatori.",
          responseMimeType: "application/json",
          responseSchema: {
            type: "OBJECT",
            properties: {
              rules: {
                type: "ARRAY",
                items: { type: "STRING" },
                description: "Brevi frasi contenenti regole di comportamento principali, divieti fondamentali (es. distanze, armi, tesserino)."
              },
              datesAndPeriods: {
                type: "ARRAY",
                items: { type: "STRING" },
                description: "Sintesi dei principali periodi di apertura/chiusura e date importanti estratti dal calendario venatorio."
              },
              allowedSpecies: {
                type: "ARRAY",
                items: { type: "STRING" },
                description: "Sintesi dei limiti di specie o carnieri significativi menzionati."
              },
              generalInfo: {
                type: "ARRAY",
                items: { type: "STRING" },
                description: "Note aggiuntive, sanzioni, raccomandazioni per la sicurezza e consigli utili."
              }
            },
            required: ["rules", "datesAndPeriods", "allowedSpecies", "generalInfo"]
          }
        }
      });
      
      const text = geminiResponse.text;
      if (!text) throw new Error("Empty response from AI");
      
      res.json(JSON.parse(text));
    } catch (error: any) {
      console.error("PDF Regulation summary extraction failed:", error);
      res.status(500).json({ error: `Estrazione riassunto regolamento fallita: ${error.message}` });
    }
  });

  app.post("/api/regulation/ask", requireAuth, async (req, res) => {
    const { question } = req.body || {};
    if (typeof question !== 'string' || question.trim().length === 0 || question.length > 1000) {
      return res.status(400).json({ error: "Domanda non valida." });
    }

    const pdfPath = path.join(process.cwd(), 'public', 'regulation.pdf');
    if (!fs.existsSync(pdfPath)) {
      await restorePdfFromFirestore(pdfPath);
    }
    if (!fs.existsSync(pdfPath)) return res.status(404).json({ error: "Regolamento PDF non disponibile sul server." });
    
    const client = getAiClient();
    if (!client) return res.status(500).json({ error: "AI non configurata." });

    try {
      const dataBuffer = fs.readFileSync(pdfPath);
      const geminiResponse = await client.models.generateContent({
        model: "gemini-3.6-flash",
        contents: {
          parts: [
            { inlineData: { data: dataBuffer.toString("base64"), mimeType: "application/pdf" } },
            { text: `Rispondi brevemente a questa domanda basandoti sull'allegato: ${question}` }
          ]
        },
        config: {
          systemInstruction: "Sei l'assistente ufficiale del lago di caccia. Rispondi in modo cordiale, chiaro e conciso in lingua italiana basandoti esclusivamente sul regolamento PDF allegato. Se non trovi l'informazione nel PDF, dillo gentilmente spiegando che non è specificata nel regolamento corrente."
        }
      });
      
      const text = geminiResponse.text;
      res.json({ answer: text || "Non è stato possibile elaborare una risposta." });
    } catch (error: any) {
      console.error("PDF Query failed:", error);
      res.status(500).json({ error: `Impossibile analizzare la domanda: ${error.message}` });
    }
  });

  // Safe JSON error handler for API routes (prevents stack trace leaks)
  app.use('/api', (err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[API Error]', err?.message || err);
    const status = typeof err?.status === 'number' ? err.status : 400;
    res.status(status).json({ error: err?.message || 'Richiesta non valida.' });
  });

  // Serve static files and handle SPA fallback
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    const publicPath = path.resolve(process.cwd(), 'public');
    
    // Order matters: public (dynamic uploads) takes precedence, then dist (hashed assets)
    app.use(express.static(publicPath));
    app.use(express.static(distPath));
    
    app.get("*", (req, res) => {
      const indexPath = path.join(distPath, "index.html");
      fs.readFile(indexPath, 'utf8', (err, htmlData) => {
        if (err) {
          return res.sendFile(indexPath);
        }
        
        const configScript = `
          <script>
            window.__RUNTIME_CONFIG__ = {
              VITE_FIREBASE_PROJECT_ID: ${JSON.stringify(process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || '')},
              VITE_FIREBASE_APP_ID: ${JSON.stringify(process.env.FIREBASE_APP_ID || process.env.VITE_FIREBASE_APP_ID || '')},
              VITE_FIREBASE_API_KEY: ${JSON.stringify(process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY || '')},
              VITE_FIREBASE_AUTH_DOMAIN: ${JSON.stringify(process.env.FIREBASE_AUTH_DOMAIN || process.env.VITE_FIREBASE_AUTH_DOMAIN || '')},
              VITE_FIREBASE_FIRESTORE_DATABASE_ID: ${JSON.stringify(process.env.FIREBASE_FIRESTORE_DATABASE_ID || process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || '(default)')},
              VITE_FIREBASE_STORAGE_BUCKET: ${JSON.stringify(process.env.FIREBASE_STORAGE_BUCKET || process.env.VITE_FIREBASE_STORAGE_BUCKET || '')},
              VITE_FIREBASE_MESSAGING_SENDER_ID: ${JSON.stringify(process.env.FIREBASE_MESSAGING_SENDER_ID || process.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '')}
            };
          </script>
        `;
        
        const modifiedHtml = htmlData.replace('</head>', `${configScript}</head>`);
        res.send(modifiedHtml);
      });
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server listening on port ${PORT}`);
  });
}


startServer().catch((err) => {
  console.error("Critical error starting server:", err);
  process.exit(1);
});
