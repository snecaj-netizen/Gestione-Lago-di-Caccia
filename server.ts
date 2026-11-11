import express from "express";
import path from "path";
import fs from "fs";
import multer from "multer";
import { GoogleGenAI, Type } from "@google/genai";
import dotenv from "dotenv";
dotenv.config();

// Start of Firebase Server Initialization via REST API
const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID;
const FIREBASE_API_KEY = process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY;
const FIREBASE_DATABASE_ID = process.env.FIREBASE_FIRESTORE_DATABASE_ID || process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || '(default)';
const isFirebaseConfigured = !!FIREBASE_PROJECT_ID && !!FIREBASE_API_KEY;

if (isFirebaseConfigured) {
  console.log("[Firebase Server REST] Configurato con successo con Project ID:", FIREBASE_PROJECT_ID, "e Database ID:", FIREBASE_DATABASE_ID);
} else {
  console.warn("[Firebase Server REST] Credenziali mancanti in env. Il PDF non sarà salvato su Firestore.");
}

async function restGetDoc(collection: string, docId: string) {
  if (!isFirebaseConfigured) return null;
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/${FIREBASE_DATABASE_ID}/documents/${collection}/${docId}?key=${FIREBASE_API_KEY}`;
  const res = await fetch(url);
  if (res.status === 404) return null;
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firestore REST GET error: ${res.status} - ${text}`);
  }
  
  const responseJson = await res.json();
  const result: Record<string, any> = {};
  if (responseJson.fields) {
    for (const [key, valObj] of Object.entries(responseJson.fields) as any) {
      if (valObj.stringValue !== undefined) {
        result[key] = valObj.stringValue;
      } else if (valObj.doubleValue !== undefined) {
        result[key] = Number(valObj.doubleValue);
      } else if (valObj.integerValue !== undefined) {
        result[key] = parseInt(valObj.integerValue, 10);
      } else if (valObj.booleanValue !== undefined) {
        result[key] = valObj.booleanValue;
      } else if (valObj.nullValue !== undefined) {
        result[key] = null;
      }
    }
  }
  return result;
}

async function restSetDoc(collection: string, docId: string, fields: Record<string, any>) {
  if (!isFirebaseConfigured) return null;
  
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/${FIREBASE_DATABASE_ID}/documents/${collection}/${docId}?key=${FIREBASE_API_KEY}`;
  
  const firestoreFields: Record<string, any> = {};
  for (const [key, val] of Object.entries(fields)) {
    if (typeof val === 'number') {
      firestoreFields[key] = { doubleValue: val };
    } else if (typeof val === 'boolean') {
      firestoreFields[key] = { booleanValue: val };
    } else if (val === null || val === undefined) {
      firestoreFields[key] = { nullValue: null };
    } else {
      firestoreFields[key] = { stringValue: String(val) };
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
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/${FIREBASE_DATABASE_ID}/documents/${collection}/${docId}?key=${FIREBASE_API_KEY}`;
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

  // Proactively clear oversized or database cookies sent by clients to permanently cure HTTP 431
  app.use((req, res, next) => {
    const rawCookie = req.headers.cookie;
    if (rawCookie) {
      const cookies = rawCookie.split(';');
      for (const c of cookies) {
        const [rawName] = c.split('=');
        const name = (rawName || '').trim();
        if (name.startsWith('lake_db_') || name.startsWith('lake_app_') || c.length > 200) {
          res.clearCookie(name, { path: '/' });
          res.append('Set-Cookie', `${name}=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0; SameSite=Lax`);
        }
      }
    }
    next();
  });

  app.use(express.json());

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

  // API Routes
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", env: process.env.NODE_ENV });
  });

  const SERVER_START_TIME = Date.now();
  let APP_VERSION = "1.0.0";
  try {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, "package.json"), "utf8"));
    APP_VERSION = pkg.version || "1.0.0";
  } catch (e) {}

  app.get("/api/version", (req, res) => {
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

  app.get("/api/weather", async (req, res) => {
    const { latitude, longitude } = req.query;
    if (latitude === undefined || longitude === undefined) return res.status(400).json({ error: "Missing coords" });

    const fetchForecast = async () => {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&hourly=temperature_2m,precipitation_probability,precipitation,wind_speed_10m,wind_direction_10m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,wind_speed_10m_max,wind_direction_10m_dominant,precipitation_probability_max,precipitation_sum&forecast_days=14&timezone=auto`;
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

  app.post("/api/ai/hunt-prediction", async (req, res) => {
    const { weatherSummary } = req.body;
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

  app.post("/api/ai/recipe-search", async (req, res) => {
    const { query, recipes } = req.body;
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

  app.post("/api/ai/recipe-generate", async (req, res) => {
    const { prompt } = req.body;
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
  // Logo API & Auto-restore
  async function migrateDataFromOldProject() {
    const oldProj = 'gen-lang-client-0749758961';
    const oldKey = 'AIzaSyD2dyS8Kwfk3ezsLBDD7eUXPhGotufV1Co';
    const oldDbs = ['ai-studio-7a54f228-75ee-41f0-9810-719cd287b2b7', '(default)'];

    const collections = [
      'notifications',
      'hunting_days',
      'users',
      'hunting_times',
      'photos',
      'transactions',
      'budget_items',
      'harvests',
      'recipes',
      'hunting_limits',
      'tesserino_entries'
    ];

    let totalMigrated = 0;
    const results: Record<string, number> = {};

    for (const col of collections) {
      let docs: any[] = [];
      let success = false;

      for (const dbId of oldDbs) {
        try {
          const listUrl = `https://firestore.googleapis.com/v1/projects/${oldProj}/databases/${dbId}/documents/${col}?key=${oldKey}`;
          const listRes = await fetch(listUrl);
          if (listRes.ok) {
            const listJson = await listRes.json();
            docs = listJson.documents || [];
            success = true;
            break;
          } else {
            const txt = await listRes.text();
            console.log(`Failed fetch old col ${col} with db ${dbId}: ${listRes.status} - ${txt}`);
          }
        } catch (e: any) {
          console.log(`Exception fetch old col ${col} with db ${dbId}:`, e.message);
        }
      }

      if (!success) {
        results[col] = 0;
        continue;
      }

      let count = 0;
      for (const docObj of docs) {
        try {
          const nameParts = docObj.name.split('/');
          const docId = nameParts[nameParts.length - 1];

          const rawFields = docObj.fields || {};
          const parsedFields: Record<string, any> = {};
          for (const [key, valObj] of Object.entries(rawFields) as any) {
            if (valObj.stringValue !== undefined) parsedFields[key] = valObj.stringValue;
            else if (valObj.doubleValue !== undefined) parsedFields[key] = Number(valObj.doubleValue);
            else if (valObj.integerValue !== undefined) parsedFields[key] = parseInt(valObj.integerValue, 10);
            else if (valObj.booleanValue !== undefined) parsedFields[key] = valObj.booleanValue;
            else if (valObj.nullValue !== undefined) parsedFields[key] = null;
          }

          await restSetDoc(col, docId, parsedFields);
          count++;
          totalMigrated++;
        } catch (docErr) {
          console.error(`Error migrating doc in ${col}:`, docErr);
        }
      }
      results[col] = count;
      console.log(`Migrated ${count} documents for collection ${col}`);
    }

    return { totalMigrated, results };
  }

  app.post("/api/admin/migrate-db", async (req, res) => {
    try {
      const report = await migrateDataFromOldProject();
      res.json({ success: true, message: "Migrazione completata con successo!", report });
    } catch (err: any) {
      console.error("Migration failed:", err);
      res.status(500).json({ error: `Migrazione fallita: ${err.message}` });
    }
  });

  app.get("/logo_lago.png", async (req, res, next) => {
    const logoPath = path.join(process.cwd(), 'public', 'logo_lago.png');
    if (!fs.existsSync(logoPath)) {
      await restoreLogoFromFirestore(logoPath);
    }
    next();
  });

  app.get("/api/admin/check-logo", async (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    const logoPath = path.join(process.cwd(), 'public', 'logo_lago.png');
    let exists = fs.existsSync(logoPath);
    if (!exists) {
      exists = await restoreLogoFromFirestore(logoPath);
    }
    const size = exists ? fs.statSync(logoPath).size : 0;
    res.json({ exists, name: 'logo_lago.png', size });
  });

  app.post("/api/admin/upload-logo", uploadLogo.single('logo'), async (req, res) => {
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
  app.get("/api/regulation/download", async (req, res) => {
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

  app.get("/api/admin/check-regulation", async (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    const pdfPath = path.join(process.cwd(), 'public', 'regulation.pdf');
    let exists = fs.existsSync(pdfPath);
    if (!exists) {
      exists = await restorePdfFromFirestore(pdfPath);
    }
    const size = exists ? fs.statSync(pdfPath).size : 0;
    res.json({ exists, name: 'regulation.pdf', size });
  });
  
  app.delete("/api/admin/delete-regulation", async (req, res) => {
    const pdfPath = path.join(process.cwd(), 'public', 'regulation.pdf');
    if (fs.existsSync(pdfPath)) fs.unlinkSync(pdfPath);
    await deletePdfFromFirestore();
    res.json({ success: true });
  });
  
  app.post("/api/admin/upload-regulation", uploadPdf.single('pdf'), async (req, res) => {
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

  app.post("/api/admin/extract-limits", async (req, res) => {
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

  app.post("/api/admin/extract-hunting-times", async (req, res) => {
    const pdfPath = path.join(process.cwd(), 'public', 'regulation.pdf');
    if (!fs.existsSync(pdfPath)) {
      await restorePdfFromFirestore(pdfPath);
    }
    if (!fs.existsSync(pdfPath)) return res.status(404).json({ error: "PDF non trovato. Carica prima il calendario venatorio." });
    
    const client = getAiClient();
    if (!client) return res.status(500).json({ error: "AI not configured" });

    const { seasonStart, seasonEnd } = req.body;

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

  app.post("/api/admin/extract-regulation-summary", async (req, res) => {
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

  app.post("/api/regulation/ask", async (req, res) => {
    const { question } = req.body;
    if (!question) return res.status(400).json({ error: "Missing question" });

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
