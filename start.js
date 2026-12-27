const server = require("./main/main.js");
const plug = require("./plug/plug.js");
const setupEagler = require("./cs.js");
const initPhone = require("./phone/init.js");
const chalk = require("chalk-palette");
const BANK = require("sequelize-game-bank");
const MED = require("med-cms");
const setupCli = require("./cli.js");

require("./bot/index.js");
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const cli = setupCli(server, {
  port: 3000,
  host: "0.0.0.0",
  password: "123",
});
const seq = require("./plug/sequrity/seq.js");
cli.register("ip ban", "Забанить IP", ([ip]) => {
  if (!ip) return chalk.Orange("Укажите IP-адрес!");
  const ok = seq.banIp(ip);
  return ok
    ? chalk.Green(`IP ${chalk.Bold(ip)} добавлен в чёрный список.`)
    : chalk.Red(`Нельзя забанить защищённый админский IP (${ip}).`);
});

cli.register("ip unban", "Разбанить IP", ([ip]) => {
  if (!ip) return chalk.Orange("Укажите IP-адрес!");
  const ok = seq.unbanIp(ip);
  return ok
    ? chalk.Green(`IP ${chalk.Bold(ip)} разбанен.`)
    : chalk.Orange(`IP ${ip} не найден в списке банов.`);
});

cli.register(
  "ip list",
  "Показать все забаненные IP",
  () => {
    const list = seq.getBannedList();
    return list.length
      ? `${chalk.Aqua("Забаненные IP:")}\n  ${list.join("\n  ")}`
      : chalk.Gray("Список забаненных IP пуст.");
  },
  4000,
);
(async () => {
  try {
    await MED(server);
    await delay(2000);
    await BANK(server);
    plug(server);
    setupEagler(server);
    await initPhone(server);
    cli.start(async () => {
      await delay(3000);
      await chalk.logoTextAnimation("CITY—CMS", {
        color: "blue",
        speed: 1.2,
        style: "forge",
      });
      cli.enableHotkeys();
    });
  } catch (error) {
    console.error("Критическая ошибка инициализации сервера:", error);
    process.exit(1);
  }
})();
