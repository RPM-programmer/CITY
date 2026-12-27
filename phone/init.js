const { WebSocketServer } = require("ws");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const log = require("custom-color-logs").print;
const DB_PATH = path.join(__dirname, "db.json");
const BadWordsNext = require("bad-words-next");

function normalizeText(text) {
  const rawUserText = text.replace(/--\(Scaptcha AI:.*?\)--/gs, "");
  const charMap = {
    a: "а",
    "@": "а",
    b: "в",
    6: "б",
    c: "с",
    e: "е",
    3: "е",
    h: "н",
    k: "к",
    m: "м",
    o: "о",
    0: "о",
    p: "р",
    t: "т",
    x: "х",
    y: "у",
    1: "и",
    $: "с",
  };

  return (
    rawUserText
      .toLowerCase()
      .replace(/[a-z0-9@$]/g, (char) => charMap[char] || char)
      .replace(/[^а-яё\s]/g, "")
      .replace(/\s+/g, " ")
      .trim()
  );
}
const badWordsRegex =
  /(^|\s)(хуй|хуе|пизд|бля|еба|ебл|сук|мудак|лох|дебил|даун|идиот|тварь|мраз)[а-яё]*/i;
const scamPatterns = [
  /безопасн[а-яё]* счет/,
  /код[а-яё]* из (смс|сообщен)/,
  /назов[а-яё]* код/,
  /три цифр/,
  /перев[а-яё]* (на карт|деньг|средств|срочн)/,
  /деньг[а-яё]* гон/,
  /гон[а-яё]* деньг/,
  /легк[а-яё]* заработ/,
  /крипт[а-яё]* арбитраж/,
  /служба безопасн/,
  /перейдит[а-яё]* по ссылк/,
  /вы выиграл/,
  /кредит на ваш[а-яё]* им/,
  /странн[а-яё]* активност/,
  /подозрительн[а-яё]* операц/,
  /удостоверен[а-яё]* (мвд|фсб|кгб|полиц|милиц)/,
];
const ruAndScamDict = {
  id: "ru-scam",
  words: [
    "*хуй*",
    "*хуе*",
    "*пизд*",
    "*бля*",
    "*еба*",
    "*ебл*",
    "*сук*",
    "*мудак*",
    "*лох*",
    "*дебил*",
    "*тварь*",
    "*мраз*",
    "безопасный счет",
    "код из смс",
    "перевод на карту",
    "деньги гони",
    "арбитраж крипты",
    "служба безопасности",
    "странная активность",
  ],
  lookalike: {
    a: "а",
    "@": "а",
    b: "в",
    6: "б",
    c: "с",
    e: "е",
    3: "е",
    o: "о",
    0: "о",
    p: "р",
    x: "х",
    y: "у",
    1: "и",
    $: "с",
  },
};

const filter = new BadWordsNext({ data: ruAndScamDict });
function checkTextLocal(rawText) {
  const cleanText = normalizeText(rawText);
  const hasProfanity =
    badWordsRegex.test(cleanText) || filter.check(cleanText);
  const foundScamTriggers = scamPatterns.filter((pattern) =>
    pattern.test(cleanText),
  );

  return {
    isClean: !hasProfanity && foundScamTriggers.length === 0,
    hasProfanity,
    isScam: foundScamTriggers.length > 0,
    matchedTriggersCount: foundScamTriggers.length,
  };
}

function loadDB() {
  if (!fs.existsSync(DB_PATH)) {
    const initial = { users: {}, messages: [], sessions: {} };
    fs.writeFileSync(DB_PATH, JSON.stringify(initial, null, 2));
    return initial;
  }
  try {
    const data = JSON.parse(fs.readFileSync(DB_PATH, "utf8"));
    if (!data.users) data.users = {};
    if (!data.messages) data.messages = [];
    if (!data.sessions) data.sessions = {};
    for (const u of Object.values(data.users)) {
      if (!u.unread) u.unread = {};
      if (!u.missedCalls) u.missedCalls = [];
      if (!u.friends) u.friends = [];
    }
    return data;
  } catch {
    return { users: {}, messages: [], sessions: {} };
  }
}

const db = loadDB();

function saveDB() {
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2));
}

function hashPassword(password) {
  return crypto.createHash("sha256").update(String(password)).digest("hex");
}

function createSessionToken(username) {
  const token = crypto.randomBytes(24).toString("hex");
  db.sessions[token] = {
    username,
    expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
  };
  saveDB();
  return token;
}

function getChatId(userA, userB) {
  return [userA, userB].sort().join("::");
}

function initPhone(app) {
  const wss = new WebSocketServer({ noServer: true });
  const onlineUsers = new Map();

  function send(ws, payload) {
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify(payload));
    }
  }

  function sendFriendsUpdate(username) {
    const ws = onlineUsers.get(username);
    const userRecord = db.users[username];
    if (!ws || !userRecord) return;

    const unreadMap = userRecord.unread || {};
    const friendsList = (userRecord.friends || []).map((friendName) => ({
      username: friendName,
      online: onlineUsers.has(friendName),
      unread: unreadMap[friendName] || 0,
    }));

    send(ws, { type: "friends_list", friends: friendsList });
  }

  function notifyFriendsStatus(username) {
    const userRecord = db.users[username];
    if (!userRecord) return;

    for (const friendName of userRecord.friends || []) {
      sendFriendsUpdate(friendName);
    }
  }

  function deliverOfflineEvents(ws, username) {
    const userRecord = db.users[username];
    if (!userRecord) return;

    if (userRecord.missedCalls && userRecord.missedCalls.length > 0) {
      send(ws, { type: "missed_calls", calls: userRecord.missedCalls });
      userRecord.missedCalls = [];
      saveDB();
    }
  }

  function bindUserSocket(ws, username, token) {
    const oldWs = onlineUsers.get(username);
    if (oldWs && oldWs !== ws) {
      send(oldWs, {
        type: "session_replaced",
        error: "Выполнен вход с другого окна",
      });
      oldWs.close();
    }

    onlineUsers.set(username, ws);
    send(ws, { type: "auth_ok", username, token });
    sendFriendsUpdate(username);
    notifyFriendsStatus(username);
    deliverOfflineEvents(ws, username);
  }

  const originalListen = app.listen.bind(app);
  app.listen = function (...args) {
    const httpServer = originalListen(...args);

    httpServer.on("upgrade", (request, socket, head) => {
      const pathname = request.url.split("?")[0];
      if (pathname === "/phone-ws") {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit("connection", ws, request);
        });
      }
    });

    console.log(
      "[Phone] WebSocket (демонстрация экрана, рингтон, офлайн-уведомления) запущен на /phone-ws",
    );
    return httpServer;
  };

  wss.on("connection", (ws) => {
    let currentUser = null;

    ws.on("message", (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        console.log(log.ServerMessagerError("Ошибка парсинга JSON"));
        return;
      }

      if (msg.type === "auth_token") {
        const token = String(msg.token || "").trim();
        const session = db.sessions[token];

        if (
          !session ||
          session.expiresAt < Date.now() ||
          !db.users[session.username]
        ) {
          if (session) {
            delete db.sessions[token];
            saveDB();
          }
          return send(ws, { type: "token_invalid" });
        }

        currentUser = session.username;
        bindUserSocket(ws, currentUser, token);
        return;
      }

      if (msg.type === "register") {
        const username = String(msg.username || "")
          .trim()
          .slice(0, 20);
        const password = String(msg.password || "").trim();

        if (username.length < 2 || password.length < 3) {
          return send(ws, {
            type: "auth_error",
            error: "Логин от 2 символов, пароль от 3 символов",
          });
        }
        if (db.users[username]) {
          return send(ws, {
            type: "auth_error",
            error: "Пользователь с таким логином уже существует",
          });
        }

        db.users[username] = {
          passwordHash: hashPassword(password),
          friends: [],
          unread: {},
          missedCalls: [],
          createdAt: Date.now(),
        };

        const token = createSessionToken(username);
        currentUser = username;
        bindUserSocket(ws, username, token);
        return;
      }

      if (msg.type === "login") {
        const username = String(msg.username || "").trim();
        const password = String(msg.password || "").trim();
        const userRecord = db.users[username];

        if (!userRecord || userRecord.passwordHash !== hashPassword(password)) {
          return send(ws, {
            type: "auth_error",
            error: "Неверный логин или пароль",
          });
        }

        const token = createSessionToken(username);
        currentUser = username;
        bindUserSocket(ws, username, token);
        return;
      }

      if (msg.type === "logout") {
        const token = String(msg.token || "").trim();
        if (token && db.sessions[token]) {
          delete db.sessions[token];
          saveDB();
        }
        if (currentUser && onlineUsers.get(currentUser) === ws) {
          onlineUsers.delete(currentUser);
          notifyFriendsStatus(currentUser);
        }
        currentUser = null;
        return;
      }

      if (!currentUser) return;

      if (msg.type === "add_friend") {
        const target = String(msg.username || "").trim();
        if (!target || target === currentUser) {
          return send(ws, {
            type: "toast",
            error: "Некорректное имя пользователя",
          });
        }
        if (!db.users[target]) {
          return send(ws, {
            type: "toast",
            error: `Пользователь "${target}" не найден`,
          });
        }

        const myFriends = db.users[currentUser].friends;
        const targetFriends = db.users[target].friends;

        if (myFriends.includes(target)) {
          return send(ws, { type: "toast", error: "Уже в списке друзей" });
        }

        myFriends.push(target);
        if (!targetFriends.includes(currentUser)) {
          targetFriends.push(currentUser);
        }
        saveDB();

        send(ws, { type: "toast", text: `${target} добавлен в друзья` });
        sendFriendsUpdate(currentUser);
        sendFriendsUpdate(target);
        return;
      }

      if (msg.type === "get_history") {
        const peer = String(msg.with || "").trim();
        const chatId = getChatId(currentUser, peer);
        const history = db.messages
          .filter((m) => m.chatId === chatId)
          .slice(-100);

        if (db.users[currentUser] && db.users[currentUser].unread) {
          delete db.users[currentUser].unread[peer];
          saveDB();
          sendFriendsUpdate(currentUser);
        }

        send(ws, { type: "chat_history", with: peer, messages: history });
        return;
      }

      if (msg.type === "mark_read") {
        const peer = String(msg.with || "").trim();
        if (
          db.users[currentUser] &&
          db.users[currentUser].unread &&
          db.users[currentUser].unread[peer]
        ) {
          delete db.users[currentUser].unread[peer];
          saveDB();
          sendFriendsUpdate(currentUser);
        }
        return;
      }

      if (msg.type === "private_msg") {
        const to = String(msg.to || "").trim();
        var text = String(msg.text || "")
          .trim()
          .slice(0, 1000);
        if (!to || !text || !db.users[to]) return;
                const checkResult = checkTextLocal(text);
        if (!checkResult.isClean) {
          text += `--(LSSC сообщает что в данном сообщении найдёны маты, мошеннические слова. Будте бдительны! Не переходите по ссылкам и не сообщайте личную информацию!)--`;
        } else {
          text += `(--Текстовый контент прошёл проверку LSSC. Безопастно.--)`;
        }

        const messageObj = {
          id: Date.now() + Math.random().toString(36).slice(2, 6),
          chatId: getChatId(currentUser, to),
          from: currentUser,
          to,
          text,
          time: new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
        };


        db.messages.push(messageObj);

        const targetUser = db.users[to];
        if (!targetUser.unread) targetUser.unread = {};
        targetUser.unread[currentUser] =
          (targetUser.unread[currentUser] || 0) + 1;
        saveDB();

        send(ws, { type: "private_msg", message: messageObj });

        const targetWs = onlineUsers.get(to);
        if (targetWs) {
          send(targetWs, { type: "private_msg", message: messageObj });
          sendFriendsUpdate(to);
        }
        return;
      }

      // Сигналинг звонков + запись пропущенного вызова, если абонент не в сети
      if (
        [
          "call_offer",
          "call_answer",
          "call_ice",
          "call_hangup",
          "call_reject",
          "call_mode",
        ].includes(msg.type)
      ) {
        const targetWs = onlineUsers.get(msg.to);

        if (!targetWs || targetWs.readyState !== 1) {
          if (msg.type === "call_offer" && db.users[msg.to]) {
            const targetUser = db.users[msg.to];
            if (!targetUser.missedCalls) targetUser.missedCalls = [];

            const callTypeLabel = msg.screen
              ? "демонстрацию экрана"
              : msg.video
                ? "видеозвонок"
                : "аудиозвонок";
            const timeStr = new Date().toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            });

            targetUser.missedCalls.push({
              from: currentUser,
              type: callTypeLabel,
              time: timeStr,
            });

            // Системное сообщение в историю чата, чтобы осталось навсегда
            db.messages.push({
              id: Date.now() + Math.random().toString(36).slice(2, 6),
              chatId: getChatId(currentUser, msg.to),
              from: currentUser,
              to: msg.to,
              text: `📞 Пропущенный вызов (${callTypeLabel})`,
              time: timeStr,
            });

            if (!targetUser.unread) targetUser.unread = {};
            targetUser.unread[currentUser] =
              (targetUser.unread[currentUser] || 0) + 1;
            saveDB();

            return send(ws, {
              type: "call_error",
              error: `Абонент ${msg.to} не в сети. Мы оставили ему уведомление о пропущенном звонке!`,
            });
          }
          return send(ws, { type: "call_error", error: "Абонент не в сети" });
        }

        send(targetWs, { ...msg, from: currentUser });
      }
    });

    ws.on("close", () => {
      if (currentUser && onlineUsers.get(currentUser) === ws) {
        onlineUsers.delete(currentUser);
        notifyFriendsStatus(currentUser);
      }
    });
  });
  return wss;
}

module.exports = initPhone;
