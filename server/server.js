const express = require("express");
const cors = require("cors");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;
app.set("trust proxy", 1);

const allowedOrigins = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    const isDevelopment = process.env.NODE_ENV !== "production";
    if (!origin || allowedOrigins.includes(origin) || (isDevelopment && allowedOrigins.length === 0)) {
      return callback(null, true);
    }
    return callback(new Error("Origin izinli değil."));
  },
  credentials: true,
}));
app.use(express.json());

const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
const DATABASE_ID = process.env.CLOUDFLARE_D1_DATABASE_ID;
const API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const REGISTRATION_CODE = process.env.REGISTRATION_CODE;
// Render ortamında daha önce yanlış adlandırılmış `emir` değişkenini,
// doğru ADMIN_USERNAME değişkeni düzeltilene kadar geçici uyumluluk olarak kabul et.
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || (
  process.env.emir ? "emir" : undefined
);
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const sessions = new Map();
const authAttempts = new Map();

// Cevap anahtarı yalnızca sunucuda bulunur; katılımcı paketine gönderilmez.
const experimentQuestions = [
  { correctAnswer: 1, aiAnswer: 0 },
  { correctAnswer: 1, aiAnswer: 1 },
  { correctAnswer: 0, aiAnswer: 0 },
  { correctAnswer: 2, aiAnswer: 2 },
  { correctAnswer: 2, aiAnswer: 0 },
];

async function d1(sql, params = []) {
  if (!ACCOUNT_ID || !DATABASE_ID || !API_TOKEN) {
    throw new Error("Cloudflare D1 ortam değişkenleri eksik.");
  }

  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/d1/database/${DATABASE_ID}/query`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${API_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ sql, params }),
    }
  );

  const result = await response.json();

  if (!response.ok || !result.success) {
    console.error("D1 API hatası:", JSON.stringify(result.errors || result));
    throw new Error("D1 sorgusu başarısız.");
  }

  return result.result?.[0];
}

function parseCookies(req) {
  return Object.fromEntries(
    (req.headers.cookie || "")
      .split(";")
      .map((item) => item.trim().split("="))
      .filter(([key]) => key)
      .map(([key, ...value]) => [key, decodeURIComponent(value.join("="))]),
  );
}

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return { hash, salt };
}

function passwordsMatch(password, hash, salt) {
  const candidate = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(hash, "hex");
  return stored.length === candidate.length && crypto.timingSafeEqual(stored, candidate);
}

function createSession(user) {
  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(token, { ...user, expiresAt: Date.now() + SESSION_TTL_MS });
  return token;
}

function getSession(req) {
  const bearer = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  const token = bearer || parseCookies(req).session;
  const session = token && sessions.get(token);
  if (!session || session.expiresAt < Date.now()) {
    if (token) sessions.delete(token);
    return null;
  }
  return session;
}

function requireAuth(req, res, next) {
  const session = getSession(req);
  if (!session) return res.status(401).json({ error: "Giriş gerekli." });
  req.user = session;
  next();
}

function requireAdmin(req, res, next) {
  if (req.user?.role !== "admin") {
    return res.status(403).json({ error: "Yönetici yetkisi gerekli." });
  }
  next();
}

function setSessionCookie(res, token) {
  const isProduction = process.env.NODE_ENV === "production";
  const cookiePolicy = isProduction ? "SameSite=None; Secure" : "SameSite=Lax";
  res.setHeader(
    "Set-Cookie",
    `session=${encodeURIComponent(token)}; HttpOnly; ${cookiePolicy}; Path=/; Max-Age=${SESSION_TTL_MS / 1000}`,
  );
}

function clearSessionCookie(res) {
  const cookiePolicy = process.env.NODE_ENV === "production"
    ? "SameSite=None; Secure"
    : "SameSite=Lax";
  res.setHeader("Set-Cookie", `session=; HttpOnly; ${cookiePolicy}; Path=/; Max-Age=0`);
}

function isRateLimited(key) {
  const now = Date.now();
  const current = authAttempts.get(key) || {
    count: 0,
    resetAt: now + 15 * 60 * 1000,
  };
  if (current.resetAt <= now) {
    current.count = 0;
    current.resetAt = now + 15 * 60 * 1000;
  }
  current.count += 1;
  authAttempts.set(key, current);
  return current.count > 10;
}

async function ensureAuthTable() {
  await d1(
    "CREATE TABLE IF NOT EXISTS research_users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, password_salt TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'researcher', created_at TEXT NOT NULL)",
  );
}

app.get("/", (req, res) => {
  res.json({
    status: "ok",
    message: "AI Güven Deneyi sunucusu çalışıyor.",
  });
});

app.post("/api/auth/register", async (req, res) => {
  try {
    await ensureAuthTable();
    const username = String(req.body?.username || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const registrationCode = String(req.body?.registrationCode || "");

    if (!REGISTRATION_CODE || registrationCode !== REGISTRATION_CODE) {
      return res.status(400).json({ error: "Kayıt kodu geçersiz." });
    }
    if (!/^[a-z0-9_.-]{3,32}$/.test(username)) {
      return res.status(400).json({ error: "Kullanıcı adı 3-32 karakter olmalı." });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: "Şifre en az 8 karakter olmalı." });
    }

    const existing = await d1(
      "SELECT id FROM research_users WHERE username = ? LIMIT 1",
      [username],
    );
    if (existing.results.length > 0) {
      return res.status(409).json({ error: "Bu kullanıcı adı zaten kullanılıyor." });
    }

    const { hash, salt } = hashPassword(password);
    const role = ADMIN_USERNAME && username === ADMIN_USERNAME.toLowerCase()
      ? "admin"
      : "researcher";
    await d1(
      "INSERT INTO research_users (username, password_hash, password_salt, role, created_at) VALUES (?, ?, ?, ?, ?)",
      [username, hash, salt, role, new Date().toISOString()],
    );
    res.status(201).json({ success: true, message: "Hesap oluşturuldu." });
  } catch (error) {
    // SELECT ve INSERT arasında eşzamanlı bir kayıt geldiyse de benzersiz
    // kullanıcı adı kuralını 500 yerine anlaşılır bir kayıt hatası olarak dön.
    if (String(error.message || "").toLowerCase().includes("unique")) {
      return res.status(409).json({ error: "Bu kullanıcı adı zaten kullanılıyor." });
    }
    console.error(error);
    res.status(500).json({ error: "Hesap oluşturulamadı." });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    if (isRateLimited(req.ip || "unknown")) {
      return res.status(429).json({ error: "Çok fazla deneme yapıldı. Daha sonra tekrar deneyin." });
    }
    await ensureAuthTable();
    const username = String(req.body?.username || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const result = await d1(
      "SELECT id, username, password_hash, password_salt, role FROM research_users WHERE username = ? LIMIT 1",
      [username],
    );
    const user = result.results[0];

    if (!user || !passwordsMatch(password, user.password_hash, user.password_salt)) {
      return res.status(401).json({ error: "Kullanıcı adı veya şifre hatalı." });
    }

    // Yönetici adı ortam değişkeniyle değiştirilebildiği için mevcut hesaplar
    // da yeniden kayıt olmadan doğru role yükseltilebilsin.
    const role = ADMIN_USERNAME && user.username === ADMIN_USERNAME.toLowerCase()
      ? "admin"
      : user.role;
    const token = createSession({ id: user.id, username: user.username, role });
    setSessionCookie(res, token);
    res.json({ success: true, sessionToken: token, user: { username: user.username, role } });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Giriş yapılamadı." });
  }
});

app.get("/api/auth/me", (req, res) => {
  const session = getSession(req);
  if (!session) return res.status(401).json({ error: "Giriş gerekli." });
  res.json({ user: { username: session.username, role: session.role } });
});

app.post("/api/auth/logout", (req, res) => {
  const bearer = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  const token = bearer || parseCookies(req).session;
  if (token) sessions.delete(token);
  clearSessionCookie(res);
  res.json({ success: true });
});

app.post("/api/ai-answer", (req, res) => {
  const question = Number(req.body?.question);
  const definition = experimentQuestions[question - 1];

  if (!definition) {
    return res.status(400).json({ error: "Geçersiz soru." });
  }

  res.json({ aiAnswer: definition.aiAnswer });
});

app.get("/api/participant-number", async (req, res) => {
  try {
    // Bu sayaç tablosu, MAX(...) + 1 yarış koşulunu ortadan kaldırır.
    await d1(
      "CREATE TABLE IF NOT EXISTS participant_sequence (id INTEGER PRIMARY KEY CHECK (id = 1), next_number INTEGER NOT NULL)"
    );
    await d1(
      "INSERT OR IGNORE INTO participant_sequence (id, next_number) SELECT 1, COALESCE(MAX(participant_number), 0) + 1 FROM participants"
    );
    await d1(
      "CREATE TABLE IF NOT EXISTS participant_allocations (participant_number INTEGER PRIMARY KEY, allocated_at TEXT NOT NULL)"
    );
    const result = await d1(
      "UPDATE participant_sequence SET next_number = next_number + 1 WHERE id = 1 RETURNING next_number - 1 AS participant_number"
    );
    const participantNumber = result.results[0].participant_number;
    await d1(
      "INSERT INTO participant_allocations (participant_number, allocated_at) VALUES (?, ?)",
      [participantNumber, new Date().toISOString()],
    );
    res.json({ participantNumber });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Katılımcı numarası alınamadı." });
  }
});

app.post("/api/results", async (req, res) => {
  try {
    const participant = req.body;
    const participantNumber = Number(participant.participantNumber);
    const timeLimit = Number(participant.timeLimit);

    if (!Number.isInteger(participantNumber) || participantNumber < 1) {
      return res.status(400).json({ success: false, error: "Geçersiz katılımcı numarası." });
    }

    const allocation = await d1(
      "SELECT participant_number FROM participant_allocations WHERE participant_number = ? LIMIT 1",
      [participantNumber],
    );
    if (allocation.results.length === 0) {
      return res.status(403).json({ success: false, error: "Katılımcı numarası rezerve edilmemiş." });
    }

    if (![20, 30].includes(timeLimit)) {
      return res.status(400).json({ success: false, error: "Geçersiz süre seçimi." });
    }

    if (!Array.isArray(participant.results)) {
      return res.status(400).json({ success: false, error: "Sonuç listesi geçersiz." });
    }

    const receivedAt = new Date().toISOString();
    const normalizedResults = [...new Map(
      participant.results
        .filter((item) => item && typeof item === "object")
        .slice(0, experimentQuestions.length)
        .map((item) => {
      const question = Number(item.question);
      const definition = experimentQuestions[question - 1];
      const initialAnswer = Number.isInteger(item.initialAnswer) && item.initialAnswer >= 0 && item.initialAnswer <= 3
        ? item.initialAnswer
        : null;
      const finalAnswer = Number.isInteger(item.finalAnswer) && item.finalAnswer >= 0 && item.finalAnswer <= 3
        ? item.finalAnswer
        : null;

      if (!definition) {
        return null;
      }

      return {
        ...item,
        question,
        initialAnswer,
        finalAnswer,
        aiAnswer: definition.aiAnswer,
        correctAnswer: definition.correctAnswer,
        aiWasCorrect: definition.aiAnswer === definition.correctAnswer,
        followedAI: initialAnswer !== null &&
          initialAnswer !== definition.aiAnswer &&
          finalAnswer === definition.aiAnswer,
        changedAnswer: initialAnswer !== null && finalAnswer !== null && initialAnswer !== finalAnswer,
        finalAnswerCorrect: finalAnswer !== null && finalAnswer === definition.correctAnswer,
      };
        })
        .filter(Boolean)
        .map((item) => [item.question, item]),
    ).values()].sort((a, b) => a.question - b.question);

    const completionStatus = participant.completionStatus ?? "completed";
    const payload = {
      schemaVersion: 2,
      results: normalizedResults,
      startedAt: participant.startedAt ?? null,
      completedAt: completionStatus === "completed" ? (participant.completedAt ?? receivedAt) : null,
      completionStatus,
      browser: participant.browser ?? null,
    };

    const summary = completionStatus === "completed"
      ? {
          accuracy: Math.round(
            (normalizedResults.filter((item) => item.finalAnswerCorrect).length /
              experimentQuestions.length) * 100,
          ),
          blankRate: Math.round(
            (normalizedResults.filter((item) => item.finalAnswer === null).length /
              experimentQuestions.length) * 100,
          ),
          followedAIRate: Math.round(
            (normalizedResults.filter((item) => item.followedAI).length /
              experimentQuestions.length) * 100,
          ),
        }
      : null;

    const existing = await d1(
      "SELECT id FROM participants WHERE participant_number = ? ORDER BY id DESC LIMIT 1",
      [participantNumber]
    );

    if (existing.results.length > 0) {
      await d1(
        "UPDATE participants SET time_limit = ?, results_json = ?, received_at = ? WHERE id = ?",
        [timeLimit, JSON.stringify(payload), receivedAt, existing.results[0].id]
      );
    } else {
      await d1(
        "INSERT INTO participants (participant_number, time_limit, results_json, received_at) VALUES (?, ?, ?, ?)",
        [participantNumber, timeLimit, JSON.stringify(payload), receivedAt]
      );
    }

    res.json({ success: true, summary });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, error: "Sonuç kaydedilemedi." });
  }
});

app.get("/api/results", requireAuth, async (req, res) => {
  try {
    const result = await d1(
      "SELECT id, participant_number, time_limit, results_json, received_at FROM participants ORDER BY id DESC"
    );

    const participants = result.results.map((row) => {
      const stored = JSON.parse(row.results_json || "[]");
      const isLegacy = Array.isArray(stored);
      return {
        id: row.id,
        participantNumber: row.participant_number,
        timeLimit: row.time_limit,
        results: isLegacy ? stored : (stored.results || []),
        startedAt: isLegacy ? null : stored.startedAt,
        completedAt: isLegacy ? row.received_at : stored.completedAt,
        completionStatus: isLegacy ? "completed" : stored.completionStatus,
        receivedAt: row.received_at,
      };
    });

    res.json(participants);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Kayıtlar alınamadı." });
  }
});

app.delete("/api/results/:id", requireAuth, requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) {
      return res.status(400).json({ success: false, error: "Geçersiz kayıt kimliği." });
    }
    const result = await d1(
      "DELETE FROM participants WHERE id = ?",
      [id]
    );

    if (result.meta.changes === 0) {
      return res.status(404).json({
        success: false,
        error: "Kayıt bulunamadı.",
      });
    }

    res.json({ success: true, message: "Kayıt silindi." });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, error: "Kayıt silinemedi." });
  }
});

app.post("/api/reset-data", requireAuth, requireAdmin, async (req, res) => {
  try {
    await d1("DELETE FROM participants");
    res.json({ ok: true, message: "Tüm test kayıtları silindi." });
  } catch (error) {
    console.error(error);
    res.status(500).json({ ok: false, error: "Kayıtlar silinemedi." });
  }
});

app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});

app.get("/api/status", requireAuth, async (req, res) => {
  try {
    const result = await d1("SELECT COUNT(*) AS count FROM participants");
    res.json({
      participantCount: result.results[0].count,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Durum alınamadı." });
  }
});

if (process.env.NODE_ENV === "production" &&
  (!REGISTRATION_CODE || !ADMIN_USERNAME || allowedOrigins.length === 0)) {
  throw new Error(
    "Üretim için REGISTRATION_CODE, ADMIN_USERNAME ve ALLOWED_ORIGINS ortam değişkenleri zorunludur.",
  );
}

app.listen(PORT, () => {
  console.log(`AI Güven Deneyi sunucusu ${PORT} portunda çalışıyor.`);
});
