const Express = require("express");
const app = Express();
const path = require("path");
const publicDir = path.join(__dirname, "..", "public");
const news = require("./db/database.js");
const game = require("./db/readGame.js");
const logger = require("custom-color-logs").print;
const multer = require("multer");
const fs = require("fs");
const sanitizeHtml = require("sanitize-html");

//app.use(Express.json());
//app.use(Express.urlencoded({ extended: true }));

app.use((req, res, next) => {
  if (!req.body) req.body = {};
  next();
});

require("./../plug/sequrity/seq.js")(app);

app.use("/", Express.static(publicDir));

const uploadDir = path.join(publicDir, "uploads");
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: 10 * 1024 * 1024,
  },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith("image/")) cb(null, true);
    else cb(new Error("Можно загружать только изображения"));
  },
});

app.get("/home", async (req, res) => {
  res.sendFile(path.join(__dirname, "..", "public", "html", "home.html"));
});

app.get("/", async (req, res) => {
  res.redirect("/home");
});

app.get("/favicon.ico", async (req, res) => {
  res.sendFile(path.join(__dirname, "..", "src", "image.png"));
});

app.get("/api/data", Express.json(), async (req, res) => {
  const newslist = await news.getNews();
  let newsStatus = true;
  if (newslist == null && newslist == undefined) newsStatus = false;
  const gameInfo = await game.get();
  res.json({
    news: newsStatus,
    "news-list": newslist.reverse(),
    "future-game": gameInfo.gameStatus,
    "game-date": gameInfo.game.date,
    "game-time": gameInfo.game.time,
  });
});

// Маршрут для поодиночной загрузки фото (по кнопке в углу миниатюры)
app.post("/news/upload", Express.json(), (req, res) => {
  upload.single("image")(req, res, (err) => {
    if (err) {
      console.log(logger.ServerError("Ошибка Multer", err.message));
      return res.status(400).json({ error: err.message });
    }
    if (!req.file) {
      return res.status(400).json({ error: "Файл не получен" });
    }
    return res.status(200).json({ url: `/uploads/${req.file.filename}` });
  });
});

// Создание новости со списком уже загруженных ссылок на изображения
app.post("/news/create", Express.json(), async (req, res) => {
  try {
    if (!req.body || !req.body.title || !req.body.text) {
      return res.status(400).json({ error: "Не заполнены обязательные поля" });
    }

    const { title, text, images } = req.body;
    const imagePaths = Array.isArray(images) ? images : [];

    const cleanText = sanitizeHtml(text, {
      allowedTags: [
        "p",
        "br",
        "hr",
        "strong",
        "b",
        "em",
        "i",
        "u",
        "s",
        "del",
        "mark",
        "sub",
        "sup",
        "a",
        "img",
        "ul",
        "ol",
        "li",
        "input",
        "h1",
        "h2",
        "h3",
        "h4",
        "h5",
        "h6",
        "blockquote",
        "code",
        "pre",
        "table",
        "thead",
        "tbody",
        "tr",
        "th",
        "td",
        "details",
        "summary",
      ],
      allowedAttributes: {
        a: ["href", "title", "target", "rel"],
        img: ["src", "alt", "loading"],
        input: ["type", "checked", "disabled"],
        th: ["align"],
        td: ["align"],
        details: ["open"],
      },
      allowedSchemes: ["http", "https", "mailto"],
    });

    await news.create(title, cleanText, imagePaths);
    return res.status(200).json({ ok: true, images: imagePaths });
  } catch (dbErr) {
    console.log(logger.ServerError("Ошибка", dbErr.message));
    return res.status(500).json({ error: "Ошибка сервера" });
  }
});

app.post("/game/set", Express.json(), async (req, res) => {
  try {
    if (!req.body || !req.body.time || !req.body.date) {
      return res.sendStatus(400);
    }
    const time = req.body.time;
    const date = req.body.date;
    game.set(true, time, date);
    res.sendStatus(200);
  } catch (err) {
    console.log(logger.ServerError("Ошибка", err.message));
    res.sendStatus(500);
  }
});

app.get("/game/delete", Express.json(), async (req, res) => {
  try {
    game.set(true, "", "");
    res.sendStatus(200);
  } catch (err) {
    console.log(logger.ServerError("Ошибка", err.message));
    res.sendStatus(500);
  }
});

app.get("/game/off", Express.json(), async (req, res) => {
  try {
    game.set(false, "", "");
    res.sendStatus(200);
  } catch (err) {
    console.log(logger.ServerError("Ошибка", err.message));
    res.sendStatus(500);
  }
});
app.httpServer = require("./../plug/sequrity/scamGuardServer.js")(app);
module.exports = app;
