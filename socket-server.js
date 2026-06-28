const { createServer } = require("node:http");
const { attachSocketServer } = require("./lib/socket-server.js");

const port = Number.parseInt(process.env.PORT || "3001", 10);
const hostname = process.env.SOCKET_HOSTNAME || "0.0.0.0";

async function main() {
  const { prisma } = await import("./lib/prisma.js");
  const httpServer = createServer((req, res) => {
    if (req.url === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  });

  attachSocketServer(httpServer, { prisma });

  httpServer.listen(port, hostname, () => {
    console.log(`> Socket server listening at http://${hostname}:${port}`);
  });
}

main().catch((error) => {
  console.error("[socket.io] failed to start socket server", error);
  process.exit(1);
});
