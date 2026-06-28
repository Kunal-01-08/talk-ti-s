const { createServer } = require("node:http");
const next = require("next");
const { attachSocketServer } = require("./lib/socket-server.js");

const port = Number.parseInt(process.env.PORT || "3000", 10);
const hostname = process.env.HOSTNAME || "0.0.0.0";
const dev = process.env.NODE_ENV
  ? process.env.NODE_ENV !== "production"
  : process.env.npm_lifecycle_event !== "start";

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

app.prepare().then(async () => {
  const [{ getToken }, { prisma }] = await Promise.all([
    import("next-auth/jwt"),
    import("./lib/prisma.js"),
  ]);
  const httpServer = createServer((req, res) => {
    if (req.url === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    handle(req, res);
  });

  attachSocketServer(httpServer, { prisma, getToken });

  httpServer.listen(port, hostname, () => {
    const mode = dev ? "development" : process.env.NODE_ENV;
    console.log(`> Server listening at http://${hostname}:${port} as ${mode}`);
  });
});
