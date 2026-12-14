import express from "express";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";

const BLOCKED_PREFIXES = [
  "/server.js",
  "/package.json",
  "/package-lock.json",
  "/metadata.json",
  "/node_modules"
];

app.use((req, res, next) => {
  const normalizedPath = req.path.toLowerCase();
  if (
    BLOCKED_PREFIXES.some(
      (prefix) => normalizedPath === prefix || normalizedPath.startsWith(`${prefix}/`)
    )
  ) {
    return res.status(404).end();
  }
  next();
});

app.use(
  express.static(__dirname, {
    dotfiles: "ignore",
    index: "index.html",
    setHeaders: (res) => {
      res.setHeader("Cache-Control", "no-cache");
    }
  })
);

app.use((req, res, next) => {
  if (req.method === "GET" && !path.extname(req.path)) {
    return res.sendFile(path.join(__dirname, "index.html"));
  }
  next();
});

app.listen(PORT, HOST, () => {
  console.log(`Server running at http://${HOST}:${PORT}`);
});
