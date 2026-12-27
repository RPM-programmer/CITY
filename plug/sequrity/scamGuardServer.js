const http = require("http");
const fs = require("fs");
const path = require("path");
const { WebSocketServer } = require("ws");
const Express = require("express");

module.exports = function initScamGuard(app) {
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server });

  const phones = new Map(); // Номер телефона -> WebSocket
  const bankClients = new Set(); // Открытые вкладки Банка

  // Файлы локального кэша и привязок на сервере CITY
  const cacheFile = path.join(__dirname, "scam_cache.json");
  const yandexBindingsFile = path.join(__dirname, "yandex_phones.json");

  const rbScamNumbers = new Set();
  let yandexBindings = {}; // { "user@yandex.by": "+375291112233" }

  // Открытые сетевые источники спам-номеров
  const EXTERNAL_FEEDS = [
    "https://raw.githubusercontent.com/nikita-b/spam-numbers-ru/master/numbers.txt",
    "https://raw.githubusercontent.com/mikhailsidorov/spam-phone-numbers/main/blacklist.txt",
  ];

  // Загрузка кэша спама и привязок Яндекс ID с диска при старте
  function loadLocalData() {
    try {
      if (fs.existsSync(cacheFile)) {
        const saved = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
        saved.forEach((num) => rbScamNumbers.add(num));
      }
      if (fs.existsSync(yandexBindingsFile)) {
        yandexBindings = JSON.parse(
          fs.readFileSync(yandexBindingsFile, "utf8"),
        );
      }
    } catch (e) {
      console.warn(
        "Не удалось прочитать локальные данные безопасности:",
        e.message,
      );
    }
  }

  function saveLocalCache() {
    try {
      fs.writeFileSync(
        cacheFile,
        JSON.stringify(Array.from(rbScamNumbers), null, 2),
      );
    } catch (e) {}
  }

  function saveYandexBindings() {
    try {
      fs.writeFileSync(
        yandexBindingsFile,
        JSON.stringify(yandexBindings, null, 2),
      );
    } catch (e) {}
  }

  // Автоматическое скачивание актуальных баз мошенников из сети
  async function fetchNetworkScamLists() {
    console.log("🌐 Синхронизация базы телефонного спама из сети...");
    let addedCount = 0;

    for (const url of EXTERNAL_FEEDS) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const text = await res.text();

        const matches = text.match(/\+?(?:375|7)\d{9,10}/g) || [];
        for (const rawNum of matches) {
          const normalized = rawNum.startsWith("+") ? rawNum : `+${rawNum}`;
          if (!rbScamNumbers.has(normalized)) {
            rbScamNumbers.add(normalized);
            addedCount++;
          }
        }
      } catch (err) {
        console.warn(`⚠️ Источник ${url} недоступен:`, err.message);
      }
    }

    if (addedCount > 0) {
      saveLocalCache();
    }
    console.log(
      `✅ База спама CITY обновлена: всего ${rbScamNumbers.size} номеров (+${addedCount} новых из сети)`,
    );
  }

  loadLocalData();
  fetchNetworkScamLists();
  setInterval(fetchNetworkScamLists, 6 * 60 * 60 * 1000);

  let currentRiskState = {
    risk: 0,
    action: "ALLOW",
    trigger: null,
    email: null,
  };

  // 1. Привязка и получение номера телефона через Яндекс ID OAuth
  app.post("/api/security/yandex-bind", Express.json(), async (req, res) => {
    const { accessToken, customPhone } = req.body;
    if (!accessToken) {
      return res.status(400).json({ error: "Не передан токен Яндекс ID" });
    }

    try {
      const yRes = await fetch("https://login.yandex.ru/info?format=json", {
        headers: { Authorization: `OAuth ${accessToken}` },
      });

      if (!yRes.ok) {
        return res
          .status(401)
          .json({ error: "Недействительный токен Яндекс ID" });
      }

      const profile = await yRes.json();
      const email = profile.default_email || profile.login;
      const yandexPhone = profile.default_phone?.number;

      if (customPhone) {
        yandexBindings[email] = customPhone.replace(/\s+/g, "");
      } else if (yandexPhone && !yandexBindings[email]) {
        yandexBindings[email] = yandexPhone.replace(/\s+/g, "");
      }

      saveYandexBindings();

      return res.json({
        ok: true,
        email,
        name: profile.real_name || profile.login,
        boundPhone: yandexBindings[email] || null,
      });
    } catch (err) {
      return res
        .status(500)
        .json({ error: "Ошибка связи с сервером Яндекс ID" });
    }
  });

  // 2. Получение привязанного номера по email Яндекс ID
  app.get("/api/security/yandex-phone", (req, res) => {
    const email = req.query.email;
    if (!email) return res.status(400).json({ error: "Укажите email" });
    res.json({
      email,
      boundPhone: yandexBindings[email] || null,
    });
  });

  // 3. Отдача объединённой базы спама для приложения Телефон CITY
  app.get("/api/security/scam-db", (req, res) => {
    res.json({
      source: "CITY Network Threat Feed + Кэш РБ",
      total: rbScamNumbers.size,
      numbers: Array.from(rbScamNumbers),
    });
  });

  // 4. Пополнение базы спама, если ИИ поймал нового мошенника
  app.post("/api/security/scam-db/report", Express.json(), (req, res) => {
    const { phone } = req.body;
    if (phone) {
      const clean = phone.replace(/\s+/g, "");
      rbScamNumbers.add(clean);
      saveLocalCache();
    }
    res.json({ ok: true, total: rbScamNumbers.size });
  });

  // 5. HTTP-резерв для обновления статуса риска ИИ и рассылки в Банк
  app.post("/api/security/risk-status", Express.json(), (req, res) => {
    const { risk, action, trigger, email } = req.body;
    currentRiskState = {
      risk,
      action,
      trigger: trigger || null,
      email: email || null,
      updatedAt: Date.now(),
    };

    const alertPayload = JSON.stringify({
      type: "security_alert",
      ...currentRiskState,
    });

    bankClients.forEach((client) => {
      if (client.readyState === 1) client.send(alertPayload);
    });

    res.json({ ok: true });
  });

  // 6. WebSocket-диспетчер VoIP-звонков и мгновенного разлогина Банка
  wss.on("connection", (ws) => {
    let registeredPhone = null;

    ws.on("message", (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }

      if (msg.type === "register_phone") {
        registeredPhone = msg.phone;
        phones.set(registeredPhone, ws);
        console.log(`📞 Абонент ${registeredPhone} подключился к сети CITY`);
      }

      if (msg.type === "register_bank") {
        bankClients.add(ws);
        if (currentRiskState.action !== "ALLOW") {
          ws.send(
            JSON.stringify({ type: "security_alert", ...currentRiskState }),
          );
        }
      }

      if (msg.target && phones.has(msg.target)) {
        phones
          .get(msg.target)
          .send(JSON.stringify({ ...msg, from: registeredPhone }));
      }

      if (msg.type === "risk_update") {
        currentRiskState = {
          risk: msg.risk,
          action: msg.action,
          trigger: msg.trigger || null,
          email: msg.email || null,
          updatedAt: Date.now(),
        };

        const alertPayload = JSON.stringify({
          type: "security_alert",
          ...currentRiskState,
        });

        bankClients.forEach((client) => {
          if (client.readyState === 1) client.send(alertPayload);
        });
      }
    });

    ws.on("close", () => {
      if (registeredPhone) phones.delete(registeredPhone);
      bankClients.delete(ws);
    });
  });

  return server;
};
