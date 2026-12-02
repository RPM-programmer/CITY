const npak = require("npak-archiver");
const path = require("path");
const { execSync } = require("child_process");

const file_l = path.join(__dirname, "log", "access.log");
const folder = path.join(__dirname, "npak");

let isShuttingDown = false;

async function cleanupAndExit() {
  // Защита от повторного срабатывания (при двойном Ctrl + C или событии exit)
  if (isShuttingDown) return;
  isShuttingDown = true;

  console.log("\nОстановка сервера и архивация логов...");

  try {
    const now = new Date();
    // Примечание: getMonth() возвращает 0-11, поэтому обычно добавляют + 1
    const file = `/npak_access-log_${now.getDate()}-${now.getMonth() + 1}-${now.getFullYear()}_${now.getSeconds()}-${now.getMinutes()}-${now.getHours()}`;

    // 1. ЖДЁМ, пока npak.pack полностью закончит работу и дорисует прогресс-бар
    await npak.pack(file_l, folder + file);
  } catch (err) {
    console.error("Ошибка при упаковке логов:", err);
  }

  // 2. После завершения прогресс-бара возвращаем терминал в нормальный вид
  try {
    if (process.stdin.isTTY) {
      process.stdin.setRawMode(false);
    }
    execSync("stty sane", { stdio: "inherit" });
  } catch {}

  // 3. Возвращаем курсор, сбрасываем цвета и делаем отступ
  process.stdout.write("\x1b[0m\x1b[?25h\n");

  // 4. Теперь безопасно выходим
  process.exit(0);
}

// Перехватываем Ctrl + C и сигнал остановки системы
process.on("SIGINT", cleanupAndExit);
process.on("SIGTERM", cleanupAndExit);
