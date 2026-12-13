const { WebSocketServer } = require("ws");

const baseMotdResponse = {
  name: "Crazy Survival",
  brand: "EaglerXServer",
  vers: "1.8.8",
  cracked: true,
  secure: false,
  uuid: "f6f53935-4ec6-4c0a-aee3-67a35b4070f2",
  type: "motd",
  data: {
    cache: true,
    motd: [
      "§c§lWE MOVED! §fNew IP: §a§lcrazysurvival.mcsh.gg",
      "§bEagler: ws://15.235.144.77:10746 §7(Use offline .html file!)",
    ],
    icon: false,
    online: 0,
    max: 0,
    players: [],
  },
};

function encodeVarInt(value) {
  const bytes = [];
  do {
    let temp = value & 0b01111111;
    value >>>= 7;
    if (value !== 0) temp |= 0b10000000;
    bytes.push(temp);
  } while (value !== 0);
  return Buffer.from(bytes);
}

module.exports = function setupEagler(app) {
  const originalListen = app.listen.bind(app);
  app.listen = function (...args) {
    const httpServer = originalListen(...args);

    // Создаём WebSocket без жёсткой привязки к одному пути
    const wss = new WebSocketServer({ noServer: true });

    // Перехватываем WebSocket-подключения и пускаем и в корень "/", и в "/eagler"
    httpServer.on("upgrade", (request, socket, head) => {
      const pathname = request.url.split("?")[0];
      if (pathname === "/" || pathname === "/eagler") {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit("connection", ws, request);
        });
      }
    });

    wss.on("connection", (ws) => {
      ws.on("message", (data, isBinary) => {
        if (
          !isBinary &&
          data.toString().toLowerCase().includes("accept: motd")
        ) {
          const response = { ...baseMotdResponse, time: Date.now() };
          ws.send(JSON.stringify(response));
          setTimeout(() => ws.close(), 100);
        } else if (isBinary) {
          const kickText = JSON.stringify({
            text: "§c§lTHE SERVER HAS MOVED!\n\n§fNew Eaglercraft Address:\n§b§lws://15.235.144.77:10746\n\n§e§lIMPORTANT:\n§7Download offline §f.html §7file to join!\n§7Websites (https://) block §fws:// §7connections.",
          });
          const textBuf = Buffer.from(kickText, "utf8");
          const packet = Buffer.concat([
            Buffer.from([0x00]),
            encodeVarInt(textBuf.length),
            textBuf,
          ]);
          ws.send(packet);
          setTimeout(() => ws.close(), 100);
        }
      });
    });

    return httpServer;
  };
};
