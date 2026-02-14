const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

let nodemailer = null;
try {
  nodemailer = require("nodemailer");
} catch {
  nodemailer = null;
}

const PORT = process.env.PORT || 3000;
const ADMIN_KEY = process.env.ADMIN_KEY || "";
const SMTP_HOST = process.env.SMTP_HOST || "";
const SMTP_PORT = Number(process.env.SMTP_PORT || 587);
const SMTP_USER = process.env.SMTP_USER || "";
const SMTP_PASS = process.env.SMTP_PASS || "";
const SMTP_SECURE = String(process.env.SMTP_SECURE || "false").toLowerCase() === "true";
const EMAIL_FROM = process.env.EMAIL_FROM || SMTP_USER || "";
const EMAIL_TO = process.env.EMAIL_TO || "";
const SESSION_TTL_MS = 1000 * 60 * 60 * 8;
const ROOT_DIR = __dirname;
// For hosting providers, set DATA_DIR to a persistent volume mount path.
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT_DIR, "data");
const DATA_FILE = path.join(DATA_DIR, "registrations.json");
const adminSessions = new Map();

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon"
};

function ensureStorage() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, "[]", "utf8");
  }
}

function readRegistrations() {
  ensureStorage();
  const raw = fs.readFileSync(DATA_FILE, "utf8").trim();
  if (!raw) {
    return [];
  }

  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeRegistrations(list) {
  fs.writeFileSync(DATA_FILE, `${JSON.stringify(list, null, 2)}\n`, "utf8");
}

function sendJson(res, code, payload, extraHeaders = {}) {
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...extraHeaders
  });
  res.end(JSON.stringify(payload));
}

function getBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";

    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1e6) {
        reject(new Error("Payload too large"));
      }
    });

    req.on("end", () => {
      if (!body) {
        resolve({});
        return;
      }

      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });

    req.on("error", reject);
  });
}

function clean(value) {
  return String(value || "").trim();
}

function validateRegistration(payload) {
  const record = {
    fullName: clean(payload.fullName),
    email: clean(payload.email).toLowerCase(),
    phone: clean(payload.phone),
    institution: clean(payload.institution),
    country: clean(payload.country),
    category: clean(payload.category),
    attendanceType: clean(payload.attendanceType),
    presentationType: clean(payload.presentationType),
    abstractTitle: clean(payload.abstractTitle),
    authors: clean(payload.authors),
    abstractText: clean(payload.abstractText),
    paymentMode: clean(payload.paymentMode),
    paymentReference: clean(payload.paymentReference),
    status: "pending"
  };

  if (!record.fullName || !record.email || !record.category || !record.attendanceType) {
    return { error: "fullName, email, category, and attendanceType are required." };
  }

  if (!/^\S+@\S+\.\S+$/.test(record.email)) {
    return { error: "Please provide a valid email address." };
  }

  if (record.abstractTitle.length > 250) {
    return { error: "abstractTitle must be 250 characters or fewer." };
  }

  if (record.authors.length > 250) {
    return { error: "authors must be 250 characters or fewer." };
  }

  const abstractWords = record.abstractText ? record.abstractText.split(/\s+/).filter(Boolean).length : 0;
  if (abstractWords > 150) {
    return { error: "abstractText must be 150 words or fewer." };
  }

  if (record.presentationType.length > 20) {
    return { error: "presentationType must be 20 characters or fewer." };
  }

  if (record.attendanceType.toLowerCase() === "presenter") {
    const presentation = record.presentationType.toLowerCase();
    if (!presentation || !["poster", "oral"].includes(presentation)) {
      return { error: "presentationType is required for presenters (Poster or Oral)." };
    }
  }

  if (record.paymentMode.length > 40) {
    return { error: "paymentMode must be 40 characters or fewer." };
  }

  if (record.paymentReference.length > 80) {
    return { error: "paymentReference must be 80 characters or fewer." };
  }

  return { record };
}

function parseCookies(req) {
  const header = req.headers.cookie || "";
  const cookies = {};

  header.split(";").forEach((part) => {
    const index = part.indexOf("=");
    if (index < 0) {
      return;
    }
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    cookies[key] = decodeURIComponent(value);
  });

  return cookies;
}

function issueAdminSession() {
  const token = crypto.randomBytes(32).toString("hex");
  adminSessions.set(token, Date.now() + SESSION_TTL_MS);
  return token;
}

function clearExpiredSessions() {
  const now = Date.now();
  for (const [token, expiresAt] of adminSessions.entries()) {
    if (expiresAt <= now) {
      adminSessions.delete(token);
    }
  }
}

function isAdminAuthenticated(req) {
  clearExpiredSessions();
  const token = parseCookies(req).admin_session;
  if (!token) {
    return false;
  }
  const expiresAt = adminSessions.get(token);
  if (!expiresAt || expiresAt <= Date.now()) {
    adminSessions.delete(token);
    return false;
  }
  adminSessions.set(token, Date.now() + SESSION_TTL_MS);
  return true;
}

function adminCookieValue(token) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `admin_session=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL_MS / 1000}${secure}`;
}

function clearAdminCookieValue() {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `admin_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`;
}

function isApiPath(urlPath) {
  if (urlPath === "/api/health") {
    return true;
  }
  if (urlPath === "/api/admin/login" || urlPath === "/api/admin/logout" || urlPath === "/api/admin/session") {
    return true;
  }
  if (urlPath === "/api/registrations" || urlPath === "/api/registrations.csv") {
    return true;
  }
  return /^\/api\/registrations\/[^/]+\/status$/.test(urlPath);
}

function buildCsv(registrations) {
  const headers = [
    "id",
    "submittedAt",
    "status",
    "fullName",
    "email",
    "phone",
    "institution",
    "country",
    "category",
    "attendanceType",
    "presentationType",
    "abstractTitle",
    "authors",
    "abstractText",
    "paymentMode",
    "paymentReference"
  ];

  const escapeCsv = (value) => {
    const text = String(value ?? "");
    if (text.includes(",") || text.includes("\"") || text.includes("\n")) {
      return `"${text.replace(/\"/g, '""')}"`;
    }
    return text;
  };

  const lines = [
    headers.join(","),
    ...registrations.map((row) => headers.map((h) => escapeCsv(row[h])).join(","))
  ];

  return `${lines.join("\n")}\n`;
}

function filterRegistrations(registrations, query) {
  const status = clean(query.get("status")).toLowerCase();
  const category = clean(query.get("category")).toLowerCase();
  const from = clean(query.get("from"));
  const to = clean(query.get("to"));

  let filtered = registrations.slice();

  if (status) {
    filtered = filtered.filter((r) => String(r.status || "pending").toLowerCase() === status);
  }

  if (category) {
    filtered = filtered.filter((r) => String(r.category || "").toLowerCase().includes(category));
  }

  if (from) {
    const fromTime = Date.parse(from);
    if (!Number.isNaN(fromTime)) {
      filtered = filtered.filter((r) => Date.parse(r.submittedAt || "") >= fromTime);
    }
  }

  if (to) {
    const toTime = Date.parse(to);
    if (!Number.isNaN(toTime)) {
      filtered = filtered.filter((r) => Date.parse(r.submittedAt || "") <= toTime + 24 * 60 * 60 * 1000 - 1);
    }
  }

  return filtered;
}

async function sendRegistrationEmail(submission) {
  if (!nodemailer) {
    return { sent: false, reason: "nodemailer is not installed" };
  }

  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS || !EMAIL_TO || !EMAIL_FROM) {
    return { sent: false, reason: "email environment variables are not fully configured" };
  }

  const transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_SECURE,
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS
    }
  });

  const lines = [
    "New registration received for BioEnviro 2026",
    "",
    `ID: ${submission.id}`,
    `Submitted At: ${submission.submittedAt}`,
    `Status: ${submission.status}`,
    `Name: ${submission.fullName}`,
    `Email: ${submission.email}`,
    `Phone: ${submission.phone || "-"}`,
    `Institution: ${submission.institution || "-"}`,
    `Country: ${submission.country || "-"}`,
    `Category: ${submission.category}`,
    `Attendance Type: ${submission.attendanceType}`,
    `Abstract Title: ${submission.abstractTitle || "-"}`
  ];

  await transporter.sendMail({
    from: EMAIL_FROM,
    to: EMAIL_TO,
    subject: `New Registration: ${submission.fullName}`,
    text: lines.join("\n")
  });

  return { sent: true };
}

function serveStatic(res, urlPath) {
  const requested = urlPath === "/" ? "/index.html" : urlPath;
  const safePath = path.normalize(requested).replace(/^([.][.][/\\])+/, "");
  const filePath = path.join(ROOT_DIR, safePath);

  if (!filePath.startsWith(ROOT_DIR)) {
    sendJson(res, 403, { error: "Forbidden" });
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      if (err.code === "ENOENT") {
        sendJson(res, 404, { error: "Not found" });
        return;
      }
      sendJson(res, 500, { error: "Failed to read file" });
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const type = MIME_TYPES[ext] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": type });
    res.end(data);
  });
}

async function handleApi(req, res, url) {
  if (req.method === "GET" && url.pathname === "/api/health") {
    sendJson(res, 200, {
      ok: true,
      conference: "BioEnviro 2026",
      registrations: readRegistrations().length
    });
    return;
  }

  if (url.pathname === "/api/admin/login" && req.method === "POST") {
    if (!ADMIN_KEY) {
      sendJson(res, 500, { error: "ADMIN_KEY is not configured on server" });
      return;
    }

    try {
      const payload = await getBody(req);
      const key = clean(payload.key);

      if (!key || key !== ADMIN_KEY) {
        sendJson(res, 401, { error: "Invalid admin key" });
        return;
      }

      const token = issueAdminSession();
      sendJson(res, 200, { ok: true }, { "Set-Cookie": adminCookieValue(token) });
      return;
    } catch (error) {
      sendJson(res, 400, { error: error.message || "Invalid request" });
      return;
    }
  }

  if (url.pathname === "/api/admin/logout" && req.method === "POST") {
    const token = parseCookies(req).admin_session;
    if (token) {
      adminSessions.delete(token);
    }
    sendJson(res, 200, { ok: true }, { "Set-Cookie": clearAdminCookieValue() });
    return;
  }

  if (url.pathname === "/api/admin/session" && req.method === "GET") {
    sendJson(res, 200, { authenticated: isAdminAuthenticated(req) });
    return;
  }

  if (url.pathname === "/api/registrations" && req.method === "POST") {
    try {
      const payload = await getBody(req);
      const { record, error } = validateRegistration(payload);

      if (error) {
        sendJson(res, 400, { error });
        return;
      }

      const entries = readRegistrations();
      const submission = {
        id: crypto.randomUUID(),
        submittedAt: new Date().toISOString(),
        status: "pending",
        ...record
      };

      entries.push(submission);
      writeRegistrations(entries);

      let emailNotification = { sent: false };
      try {
        emailNotification = await sendRegistrationEmail(submission);
      } catch (error) {
        emailNotification = { sent: false, reason: error.message || "email send failed" };
      }

      sendJson(res, 201, {
        message: "Registration submitted successfully.",
        id: submission.id,
        emailNotification
      });
      return;
    } catch (error) {
      sendJson(res, 400, { error: error.message || "Invalid request" });
      return;
    }
  }

  if (url.pathname === "/api/registrations" && req.method === "GET") {
    if (!isAdminAuthenticated(req)) {
      sendJson(res, 401, { error: "Unauthorized" });
      return;
    }

    const filtered = filterRegistrations(readRegistrations(), url.searchParams);
    sendJson(res, 200, { registrations: filtered });
    return;
  }

  if (/^\/api\/registrations\/[^/]+\/status$/.test(url.pathname) && req.method === "PATCH") {
    if (!isAdminAuthenticated(req)) {
      sendJson(res, 401, { error: "Unauthorized" });
      return;
    }

    const id = decodeURIComponent(url.pathname.split("/")[3] || "");
    if (!id) {
      sendJson(res, 400, { error: "Invalid registration ID" });
      return;
    }

    try {
      const payload = await getBody(req);
      const status = clean(payload.status).toLowerCase();

      if (!["pending", "approved", "rejected"].includes(status)) {
        sendJson(res, 400, { error: "status must be one of pending, approved, rejected" });
        return;
      }

      const entries = readRegistrations();
      const target = entries.find((r) => r.id === id);

      if (!target) {
        sendJson(res, 404, { error: "Registration not found" });
        return;
      }

      target.status = status;
      target.statusUpdatedAt = new Date().toISOString();
      writeRegistrations(entries);
      sendJson(res, 200, { ok: true, registration: target });
      return;
    } catch (error) {
      sendJson(res, 400, { error: error.message || "Invalid request" });
      return;
    }
  }

  if (url.pathname === "/api/registrations.csv" && req.method === "GET") {
    if (!isAdminAuthenticated(req)) {
      sendJson(res, 401, { error: "Unauthorized" });
      return;
    }

    const filtered = filterRegistrations(readRegistrations(), url.searchParams);
    const csv = buildCsv(filtered);
    res.writeHead(200, {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": "attachment; filename=\"registrations.csv\"",
      "Cache-Control": "no-store"
    });
    res.end(csv);
    return;
  }

  sendJson(res, 405, { error: "Method not allowed" });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    });
    res.end();
    return;
  }

  if (isApiPath(url.pathname)) {
    await handleApi(req, res, url);
    return;
  }

  if (req.method !== "GET") {
    sendJson(res, 405, { error: "Method not allowed" });
    return;
  }

  serveStatic(res, url.pathname);
});

server.listen(PORT, () => {
  console.log(`BioEnviro backend running at http://localhost:${PORT}`);
});
