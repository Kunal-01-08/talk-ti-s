const { createServer } = require("node:http");
const next = require("next");
const { attachSocketServer } = require("./lib/socket-server.js");

const port = Number.parseInt(process.env.PORT || "3000", 10);
const hostname = process.env.HOSTNAME || "localhost";
const dev = process.env.NODE_ENV !== "production";

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

app.prepare().then(async () => {
  const [{ getToken }, { prisma }] = await Promise.all([
    import("next-auth/jwt"),
    import("./lib/prisma.js"),
  ]);
  const httpServer = createServer((req, res) => {
    handle(req, res);
  });

  attachSocketServer(httpServer, { prisma, getToken });

  httpServer.listen(port, hostname, () => {
    const mode = dev ? "development" : process.env.NODE_ENV;
    console.log(`> Server listening at http://${hostname}:${port} as ${mode}`);
  });
});
