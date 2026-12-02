const fs = require("fs");
const path = require("path");
require("./arch.js");
const ALLOWED_IPS = ["127.0.0.1", "46.53.248.243", "46.56.208.218"];
const BANNED_FILE = path.join(__dirname, "log", "banned.json");

let BANNED_IPS = new Set();
try {
  if (fs.existsSync(BANNED_FILE)) {
    BANNED_IPS = new Set(JSON.parse(fs.readFileSync(BANNED_FILE, "utf8")));
  }
} catch (e) {
  console.error("Ошибка чтения banned.json:", e);
}

function saveBannedIps() {
  fs.mkdirSync(path.dirname(BANNED_FILE), { recursive: true });
  fs.writeFileSync(BANNED_FILE, JSON.stringify([...BANNED_IPS], null, 2));
}

function getClientIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  const rawIp = forwarded
    ? forwarded.split(",")[0].trim()
    : req.socket.remoteAddress;
  return (rawIp || "").replace(/^::ffff:/, "");
}

function checkAdminIp(req, res, next) {
  const clientIp = getClientIp(req);
  if (!ALLOWED_IPS.includes(clientIp)) {
    return res.status(403).send("Доступ запрещён");
  }
  next();
}

function log(app) {
  app.enable("trust proxy");

  // Глобальная проверка бана
  app.use((req, res, next) => {
    const clientIp = getClientIp(req);
    if (BANNED_IPS.has(clientIp)) {
      return res.status(403).send("Ваш IP заблокирован администратором.");
    }
    next();
  });

  // Запись логов
  app.use((req, res, next) => {
    const start = Date.now();
    res.on("finish", () => {
      const duration = Date.now() - start;
      const timestamp = new Date().toISOString();
      const ip = getClientIp(req);
      const method = req.method;
      const url = req.originalUrl;
      const status = res.statusCode;
      const logLine = `[${timestamp}] IP: ${ip} | ${method} ${url} | Status: ${status} | ${duration}ms\n`;
      fs.appendFile(
        path.join(__dirname, "log", "access.log"),
        logLine,
        (err) => {
          if (err) console.error("Ошибка записи лога в файл:", err);
        },
      );
    });
    next();
  });

  app.use(
    ["/admin", "/game.html", "/news.html", "/game/set", "/news/create"],
    checkAdminIp,
  );
}

// ВАЖНО: прикрепляем методы к самой функции log ДО module.exports
log.banIp = (ip) => {
  if (ALLOWED_IPS.includes(ip)) return false;
  BANNED_IPS.add(ip);
  saveBannedIps();
  return true;
};

log.unbanIp = (ip) => {
  const removed = BANNED_IPS.delete(ip);
  if (removed) saveBannedIps();
  return removed;
};

log.getBannedList = () => [...BANNED_IPS];

module.exports = log;
