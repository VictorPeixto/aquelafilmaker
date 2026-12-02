// Gera o index.html a partir de content/site.json (mesmo código do painel).
//   node tools/build.mjs            -> escreve index.html
//   node tools/build.mjs --stdout   -> imprime sem gravar
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { renderPage } from "../admin/render.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const content = JSON.parse(readFileSync(join(root, "content/site.json"), "utf8"));
const css = readFileSync(join(root, "css/styles.css"), "utf8");
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const html = renderPage(content, { css, today });
if (process.argv.includes("--stdout")) process.stdout.write(html);
else { writeFileSync(join(root, "index.html"), html); console.log("index.html gerado:", html.length, "bytes"); }
