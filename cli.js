const readline = require("readline");
const os = require("os");
const chalk = require("chalk-palette");

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function setupCli(app, options = {}) {
  const PORT = options.port || 3000;
  const HOST = options.host || "0.0.0.0";
  const SUDO_PASSWORD = options.password || process.env.SUDO_PASSWORD || "1234";
  const RESULT_TTL = options.resultTtl || 2500;

  let httpServer = null;
  let isPromptOpen = false;
  let rl = null;
  const commandHistory = [];

  const registry = new Map();

  function register(name, description, handler, ttl = RESULT_TTL) {
    registry.set(name, { description, handler, ttl });
  }

  // --- Переключение полноэкранного буфера ---
  function enterAltScreen() {
    if (!process.stdout.isTTY) return;
    process.stdout.write("\x1b[?1049h\x1b[2J\x1b[H");
  }

  function exitAltScreen() {
    if (!process.stdout.isTTY) return;
    process.stdout.write("\x1b[?1049l\x1b[?25h");
  }

  // --- Аварийное восстановление терминала при любых сбоях ---
  function restoreTerminal() {
    exitAltScreen();
    if (process.stdin.isTTY && process.stdin.isRaw) {
      process.stdin.setRawMode(false);
    }
  }

  process.on("exit", restoreTerminal);

  process.on("uncaughtException", (err) => {
    restoreTerminal();
    console.error("\nКритическая ошибка:", err);
    process.exit(1);
  });

  process.on("unhandledRejection", (reason) => {
    restoreTerminal();
    console.error("\nНеобработанный промис:", reason);
    process.exit(1);
  });

  // --- Управление HTTP-сервером ---
  function start(onReady) {
    if (httpServer && httpServer.listening) {
      return chalk.Orange(`Сервер ${chalk.Bold(`уже запущен`).Yellow()}!`);
    }
    if (!httpServer) {
      httpServer = app.listen(PORT, HOST, onReady);
      return chalk.Green(`Сервер запущен на http://${HOST}:${PORT}`);
    } else {
      return new Promise((resolve) => {
        httpServer.listen(PORT, HOST, () => {
          if (onReady) onReady();
          resolve(
            chalk.Green(`Успешный запуск сервера на http://${HOST}:${PORT}`),
          );
        });
      });
    }
  }

  function stop() {
    return new Promise((resolve) => {
      if (!httpServer || !httpServer.listening) {
        resolve(chalk.Orange(`Сервер ${chalk.Bold(`уже остановлен.`)}`));
        return;
      }
      if (httpServer.closeAllConnections) {
        httpServer.closeAllConnections();
      }
      httpServer.close(() => {
        resolve(chalk.Green(`Сервер успешно остановлен`));
      });
    });
  }

  // --- Базовые встроенные команды ---
  register("server start", "Запустить HTTP-сервер", () => start());
  register("server stop", "Остановить HTTP-сервер", () => stop());
  register("server restart", "Перезапустить HTTP-сервер", async () => {
    await stop();
    return start();
  });

  register(
    "server info",
    "Показать нагрузку, память и аптайм",
    () => {
      const isRunning = httpServer && httpServer.listening;
      const mem = (process.memoryUsage().rss / 1024 / 1024).toFixed(1);
      const uptimeMin = Math.floor(process.uptime() / 60);
      const load = os.loadavg()[0].toFixed(2);

      return [
        `${chalk.Aqua("Статус:")} ${isRunning ? chalk.Green("Работает") : chalk.Red("Остановлен")} (${HOST}:${PORT})`,
        `${chalk.Aqua("Память (RSS):")} ${chalk.Yellow(mem + " MB")}`,
        `${chalk.Aqua("Аптайм процесса:")} ${chalk.Yellow(uptimeMin + " мин.")}`,
        `${chalk.Aqua("Нагрузка CPU (1m):")} ${chalk.Yellow(load)}`,
        `${chalk.Aqua("Node.js:")} ${chalk.Gray(process.version)}`,
      ].join("\n");
    },
    4000,
  );

  register(
    "help",
    "Список всех доступных команд",
    () => {
      const lines = [chalk.Bold().Aqua("Доступные команды:\n")];
      for (const [cmdName, meta] of registry.entries()) {
        lines.push(
          `  ${chalk.Green(cmdName.padEnd(20))} ${chalk.Gray("—")} ${meta.description}`,
        );
      }
      lines.push(
        `  ${chalk.OrangeRed("sudo system stop".padEnd(20))} ${chalk.Gray("—")} Полная остановка процесса (требует пароль)`,
      );
      return lines.join("\n");
    },
    5000,
  );

  // --- Скрытый ввод пароля ---
  function askPassword(query) {
    return new Promise((resolve) => {
      if (process.stdin.isTTY) process.stdin.setRawMode(false);
      const passRl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
      });

      let cancelled = false;
      const onKeypress = (str, key) => {
        if (key && key.name === "escape") {
          cancelled = true;
          passRl.close();
        }
      };

      const onData = (char) => {
        if (cancelled) return;
        char = char + "";
        if (char === "\n" || char === "\r" || char === "\u0004") {
          process.stdin.removeListener("data", onData);
        } else {
          readline.clearLine(process.stdout, 0);
          readline.cursorTo(process.stdout, 0);
          process.stdout.write(
            query + chalk.Blue("*".repeat(passRl.line.length)),
          );
        }
      };

      process.stdin.on("keypress", onKeypress);
      process.stdin.on("data", onData);

      passRl.question(query, (value) => {
        process.stdin.removeListener("keypress", onKeypress);
        process.stdin.removeListener("data", onData);
        passRl.close();
        resolve(cancelled ? null : value);
      });

      passRl.on("close", () => {
        if (cancelled) {
          process.stdin.removeListener("keypress", onKeypress);
          process.stdin.removeListener("data", onData);
          resolve(null);
        }
      });
    });
  }

  function closeConsole() {
    if (rl) {
      rl.close();
      rl = null;
    }
    isPromptOpen = false;
    exitAltScreen();
    enableHotkeys();
  }

  function openCommandPrompt() {
    if (isPromptOpen) return;
    isPromptOpen = true;

    enterAltScreen();

    console.log(
      chalk.Bold().Blue("══════════════════════════════════════════════════"),
    );
    console.log(
      `  ${chalk.Bold().Aqua("CITY—CMS")} ${chalk.AliceBlue("Консоль управления сервером")}`,
    );
    console.log(
      `  ${chalk.Gray("Tab — автоподсказка | ↑↓ — история | help — список | Esc — выход")}`,
    );
    console.log(
      chalk.Bold().Blue("══════════════════════════════════════════════════\n"),
    );

    if (process.stdin.isTTY) process.stdin.setRawMode(false);

    const allCommandNames = () => [...registry.keys(), "sudo system stop"];

    rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      prompt: chalk.AliceBlue().italic("city-cms> "),
      history: [...commandHistory],
      historySize: 50,
      completer: (line) => {
        const list = allCommandNames();
        const hits = list.filter((c) => c.startsWith(line));
        return [hits.length ? hits : list, line];
      },
    });

    const onEscape = (str, key) => {
      if (key && key.name === "escape") {
        process.stdin.removeListener("keypress", onEscape);
        closeConsole();
      }
    };
    process.stdin.on("keypress", onEscape);

    rl.prompt();

    rl.on("line", async (line) => {
      process.stdin.removeListener("keypress", onEscape);
      const raw = line.trim();
      rl.close();
      rl = null;

      if (!raw) {
        closeConsole();
        return;
      }

      if (commandHistory[0] !== raw) {
        commandHistory.unshift(raw);
      }

      if (raw === "sudo system stop") {
        const pass = await askPassword(
          `\n${chalk.Bold().OrangeRed(`[sudo]`)} ${chalk.Aqua(`Введите пароль: `)}`,
        );
        if (pass === null) {
          closeConsole();
          return;
        }
        if (pass === SUDO_PASSWORD) {
          console.log(
            `\n${chalk.OrangeRed(`[sudo]`)} ${chalk.Green(`Пароль принят.`)} ${chalk.Yellow(`Остановка системы...`)}`,
          );
          await stop();
          await delay(800);
          restoreTerminal();
          process.exit(0);
        } else {
          console.log(
            `\n${chalk.OrangeRed(`[sudo]`)} ${chalk.Red(`Неправильный пароль`)}`,
          );
          await delay(RESULT_TTL);
          closeConsole();
          return;
        }
      }

      let matchedCmd = null;
      let args = [];

      const sortedNames = [...registry.keys()].sort(
        (a, b) => b.length - a.length,
      );

      for (const name of sortedNames) {
        if (raw === name || raw.startsWith(name + " ")) {
          matchedCmd = registry.get(name);
          const rest = raw.slice(name.length).trim();
          args = rest ? rest.split(/\s+/) : [];
          break;
        }
      }

      if (matchedCmd) {
        try {
          const output = await matchedCmd.handler(args);
          if (output) {
            console.log(`\n${output}`);
            await delay(matchedCmd.ttl);
          }
        } catch (err) {
          console.log(
            `\n${chalk.Red(`Ошибка выполнения команды: ${err.message}`)}`,
          );
          await delay(RESULT_TTL);
        }
      } else {
        console.log(
          `\n${chalk.OrangeRed(`Неизвестная команда: "${chalk.Aqua(raw)}". Введите help.`)}`,
        );
        await delay(RESULT_TTL);
      }

      closeConsole();
    });
  }

  // --- Горячие клавиши ---
  if (process.stdin.isTTY) {
    readline.emitKeypressEvents(process.stdin);
  }

  function enableHotkeys() {
    if (!process.stdin.isTTY) return;
    process.stdin.setRawMode(true);
    process.stdin.resume();
  }

  process.stdin.on("keypress", (str, key) => {
    if (isPromptOpen) return;

    if (key && key.ctrl && key.name === "c") {
      restoreTerminal();
      process.exit(0);
    }

    const isAltM =
      (key && key.meta && (key.name === "m" || key.name === "ь")) ||
      str === "\x1bm" ||
      str === "\x1bM" ||
      str === "\x1bь" ||
      str === "\x1bЬ";

    if (isAltM) {
      openCommandPrompt();
    }
  });
  return {
    start,
    stop,
    enableHotkeys,
    register,
  };
}
module.exports = setupCli;
