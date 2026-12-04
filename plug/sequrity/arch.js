const npak = require("npak-archiver");
const path = require("path");
const { execSync } = require("child_process");
const file_l = path.join(__dirname, "log", "access.log");
const folder = path.join(__dirname, "npak");
let isShuttingDown = false;
async function cleanupAndExit() {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log("\nОстановка сервера и архивация логов...");
  try {
    const now = new Date();
    const file = `/npak_access-log_${now.getDate()}-${now.getMonth() + 1}-${now.getFullYear()}_${now.getSeconds()}-${now.getMinutes()}-${now.getHours()}`;
    await npak.pack(file_l, folder + file);
  } catch (err) {
    console.error("Ошибка при упаковке логов:", err);
  }
  try {
    if (process.stdin.isTTY) {
      process.stdin.setRawMode(false);
    }
    execSync("stty sane", { stdio: "inherit" });
  } catch {}
  process.stdout.write("\x1b[0m\x1b[?25h\n");
  process.exit(0);
}
process.on("SIGINT", cleanupAndExit);
process.on("SIGTERM", cleanupAndExit);
