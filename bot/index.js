const fs = require("node:fs");
const path = require("node:path");
const {
  Client,
  GatewayIntentBits,
  Events,
  AttachmentBuilder,
  PermissionFlagsBits,
} = require("discord.js");
require("dotenv").config();

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

const SESSIONS_FILE = path.join(__dirname, "sessions.json");
const MAX_HISTORY_MESSAGES = 10;

// Загружаем сохранённые сессии с диска при запуске
function loadSessions() {
  try {
    if (fs.existsSync(SESSIONS_FILE)) {
      const raw = fs.readFileSync(SESSIONS_FILE, "utf8");
      return JSON.parse(raw);
    }
  } catch (error) {
    console.error("Ошибка чтения sessions.json:", error);
  }
  return {};
}

// Сохраняем сессии на диск
function saveSessions(data) {
  try {
    fs.writeFileSync(SESSIONS_FILE, JSON.stringify(data, null, 2), "utf8");
  } catch (error) {
    console.error("Ошибка сохранения sessions.json:", error);
  }
}

const allSessions = loadSessions();

function getUserData(userId) {
  if (!allSessions[userId]) {
    allSessions[userId] = {
      currentSession: "default",
      sessions: { default: [] },
    };
  }
  return allSessions[userId];
}

// Проверка, является ли пользователь администратором сервера
function isAdmin(message) {
  return Boolean(
    message.guild &&
    message.member &&
    message.member.permissions.has(PermissionFlagsBits.Administrator),
  );
}

client.once(Events.ClientReady, () => {
  console.log(`Бот запущен как ${client.user.tag}`);
});

client.on(Events.MessageCreate, async (message) => {
  if (message.author.bot) return;

  const prefixRegex = new RegExp(
    `^(?:<@!?${client.user.id}>|@(?:bot|bt|b))(?:\\s+|$)`,
    "i",
  );

  const match = message.content.match(prefixRegex);
  if (!match) return;

  const rawText = message.content.slice(match[0].length).trim();

  if (!rawText) {
    return message.reply(
      "**Команды для всех:**\n" +
        "• `@b <вопрос>` — задать вопрос ИИ\n" +
        "• `@b --сессия <имя> <вопрос>` — переключить/вспомнить сессию\n" +
        "• `@b --сессии` — список ваших сессий\n" +
        "• `@b --сброс` — очистить текущую сессию\n\n" +
        "**Только для администраторов:**\n" +
        "• `@b --img <описание>` — сгенерировать картинку\n" +
        "• `@b --vid <описание>` — сгенерировать видео\n" +
        "• `@b --voice <текст>` — озвучить текст голосом",
    );
  }

  // --- 1. ГЕНЕРАЦИЯ КАРТИНОК (Только админы) ---
  const imgMatch = rawText.match(/^(?:--img|-i)(?:\s+(.*))?$/i);
  if (imgMatch) {
    if (!isAdmin(message)) {
      return message.reply(
        "⛔ Генерация картинок доступна только администраторам сервера.",
      );
    }
    const prompt = (imgMatch[1] || "").trim();
    if (!prompt) {
      return message.reply(
        "Укажи описание картинки! Пример: `@b --img киберпанк город ночью`",
      );
    }

    try {
      await message.channel.sendTyping();
      const url = `https://gen.pollinations.ai/image/${encodeURIComponent(prompt)}?model=flux`;
      const response = await fetch(url, {
        headers: {
          Authorization: `Bearer ${process.env.POLLINATIONS_API_KEY}`,
        },
      });

      if (!response.ok) {
        const errText = await response.text();
        console.error("Ошибка генерации картинки:", response.status, errText);
        return message.reply(
          "Не удалось сгенерировать картинку. Проверь баланс или права ключа.",
        );
      }

      const arrayBuffer = await response.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      const attachment = new AttachmentBuilder(buffer, { name: "image.png" });

      return message.reply({
        content: `🎨 Готово по запросу: **${prompt}**`,
        files: [attachment],
      });
    } catch (error) {
      console.error("Ошибка картинки:", error);
      return message.reply("Произошла ошибка при создании картинки.");
    }
  }

  // --- 2. ГЕНЕРАЦИЯ ВИДЕО (Только админы) ---
  const vidMatch = rawText.match(/^(?:--vid|-v)(?:\s+(.*))?$/i);
  if (vidMatch) {
    if (!isAdmin(message)) {
      return message.reply(
        "⛔ Генерация видео доступна только администраторам сервера.",
      );
    }
    const prompt = (vidMatch[1] || "").trim();
    if (!prompt) {
      return message.reply(
        "Укажи описание видео! Пример: `@b --vid кот в скафандре летит в космосе`",
      );
    }

    try {
      const waitMsg = await message.reply(
        "🎬 Генерирую видео, это может занять 30–60 секунд...",
      );
      await message.channel.sendTyping();

      const url = `https://gen.pollinations.ai/image/${encodeURIComponent(prompt)}?model=seedance`;
      const response = await fetch(url, {
        headers: {
          Authorization: `Bearer ${process.env.POLLINATIONS_API_KEY}`,
        },
      });

      if (!response.ok) {
        const errText = await response.text();
        console.error("Ошибка генерации видео:", response.status, errText);
        return waitMsg.edit(
          "Не удалось сгенерировать видео. Проверь баланс или права ключа.",
        );
      }

      const arrayBuffer = await response.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      const attachment = new AttachmentBuilder(buffer, { name: "video.mp4" });

      await waitMsg.delete().catch(() => {});
      return message.reply({
        content: `🎬 Видео готово по запросу: **${prompt}**`,
        files: [attachment],
      });
    } catch (error) {
      console.error("Ошибка видео:", error);
      return message.reply("Произошла ошибка при создании видео.");
    }
  }

  // --- 3. ОЗВУЧКА ТЕКСТА / АУДИО (Только админы) ---
  const voiceMatch = rawText.match(/^(?:--voice|-a)(?:\s+(.*))?$/i);
  if (voiceMatch) {
    if (!isAdmin(message)) {
      return message.reply(
        "⛔ Генерация аудио доступна только администраторам сервера.",
      );
    }
    const textToSpeak = (voiceMatch[1] || "").trim();
    if (!textToSpeak) {
      return message.reply(
        "Укажи текст для озвучки! Пример: `@b --voice Всем привет на сервере!`",
      );
    }

    try {
      await message.channel.sendTyping();
      const response = await fetch(
        "https://gen.pollinations.ai/v1/audio/speech",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${process.env.POLLINATIONS_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: "tts-1",
            voice: "alloy",
            input: textToSpeak,
          }),
        },
      );

      if (!response.ok) {
        const errText = await response.text();
        console.error("Ошибка генерации аудио:", response.status, errText);
        return message.reply(
          "Не удалось озвучить текст. Проверь баланс или права ключа.",
        );
      }

      const arrayBuffer = await response.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      const attachment = new AttachmentBuilder(buffer, { name: "voice.mp3" });

      return message.reply({
        content: "🔊 Голосовое сообщение готово:",
        files: [attachment],
      });
    } catch (error) {
      console.error("Ошибка аудио:", error);
      return message.reply("Произошла ошибка при генерации аудио.");
    }
  }

  // --- 4. УПРАВЛЕНИЕ СЕССИЯМИ И ТЕКСТОВЫЙ ЧАТ (Для всех) ---
  const userData = getUserData(message.author.id);

  if (/^(?:--сессии|-list)$/i.test(rawText)) {
    const names = Object.keys(userData.sessions)
      .map((name) =>
        name === userData.currentSession
          ? `• **${name}** (активна, сообщений: ${userData.sessions[name].length})`
          : `• \`${name}\` (сообщений: ${userData.sessions[name].length})`,
      )
      .join("\n");
    return message.reply(`📚 **Твои сессии диалогов:**\n${names}`);
  }

  if (/^(?:--сброс|-reset)$/i.test(rawText)) {
    userData.sessions[userData.currentSession] = [];
    saveSessions(allSessions);
    return message.reply(
      `🧹 История сессии **${userData.currentSession}** очищена.`,
    );
  }

  const sessionMatch = rawText.match(
    /^(?:--сессия|-s)\s+([^\s]+)(?:\s+(.*))?$/i,
  );
  let question = rawText;

  if (sessionMatch) {
    const sessionName = sessionMatch[1].toLowerCase();
    question = (sessionMatch[2] || "").trim();

    userData.currentSession = sessionName;
    if (!userData.sessions[sessionName]) {
      userData.sessions[sessionName] = [];
    }
    saveSessions(allSessions);

    if (!question) {
      const historyCount = userData.sessions[sessionName].length;
      return message.reply(
        `🔄 Переключено на сессию **${sessionName}** (сохранено сообщений: ${historyCount}). Можешь продолжать диалог!`,
      );
    }
  }

  const history = userData.sessions[userData.currentSession];
  history.push({ role: "user", content: question });

  if (history.length > MAX_HISTORY_MESSAGES) {
    history.splice(0, history.length - MAX_HISTORY_MESSAGES);
  }

  try {
    await message.channel.sendTyping();

    const response = await fetch(
      "https://gen.pollinations.ai/v1/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.POLLINATIONS_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "openai",
          messages: [
            {
              role: "system",
              content: `Ты дружелюбный ИИ-помощник в Discord. Отвечай на русском языке, понятно, по делу и укладывайся в 1800 символов. Текущая сессия диалога: "${userData.currentSession}".`,
            },
            ...history,
          ],
        }),
      },
    );

    const rawBody = await response.text();
    let data = null;
    try {
      data = rawBody ? JSON.parse(rawBody) : null;
    } catch {
      console.error("Сервер вернул не JSON:", response.status, rawBody);
      history.pop();
      return message.reply(
        `Ошибка сервера ИИ (код ${response.status}). Попробуй позже.`,
      );
    }

    if (!response.ok || !data) {
      console.error("Ошибка Pollinations:", response.status, data || rawBody);
      history.pop();
      return message.reply("Ошибка при запросе к нейросети. Попробуй позже.");
    }

    const answer =
      data.choices?.[0]?.message?.content || "Не удалось придумать ответ.";

    history.push({ role: "assistant", content: answer });
    saveSessions(allSessions);

    if (answer.length > 2000) {
      await message.reply(answer.slice(0, 1997) + "...");
    } else {
      await message.reply(answer);
    }
  } catch (error) {
    console.error("Ошибка при выполнении запроса:", error);
    history.pop();
    await message.reply(
      "Произошла ошибка при подключении к нейросети. Попробуй позже!",
    );
  }
});

client.login(process.env.TOKEN);
