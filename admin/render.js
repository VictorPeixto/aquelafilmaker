// Gerador da página: content/site.json  ->  index.html
// Roda igual no navegador (painel /admin/) e no Node (tools/build.mjs). Sem dependências.

/* --- Layouts dos mosaicos ---------------------------------------------------
   l = foto horizontal, p = foto vertical. O número em cada posição é a fração da
   largura da galeria que a foto ocupa (usada no atributo sizes). */
export const FRAC = {
  l: [1], p: [1], ll: [.5, .5], pp: [.5, .5], lp: [2 / 3, 1 / 3], lll: [1 / 3, 1 / 3, 1 / 3], ppp: [1 / 3, 1 / 3, 1 / 3],
  lpp: [.5, .25, .25], ppl: [.25, .25, .5], llp: [.5, .5, .5], pppp: [.25, .25, .25, .25], lppp: [.5, .25, .25, .5],
  plpp: [.5, .5, .25, .25], pplp: [.25, .25, .5, .5], pppl: [.5, .25, .25, .5],
};
export const LAYOUT_NAMES = Object.keys(FRAC);
export const DEFAULT_WS = [320, 480, 800, 1200];
export const HERO_WS = [640, 1024, 1600, 2000];
export const CONTACT_WS = [700, 1400];
export const DEFAULT_FOCUS = "60% 6%";

export const orient = (p) => (p.w > p.h ? "l" : "p");

/** Layout de melhor encaixe para uma linha com estas orientações (ex.: "pp", "lp"). */
export function bestLayout(letters) {
  if (FRAC[letters]) return letters;
  const n = letters.length;
  let best = n === 1 ? letters : null, bestCost = 99;
  for (const name of LAYOUT_NAMES) {
    if (name.length !== n) continue;
    let cost = 0;
    for (let i = 0; i < n; i++) if (name[i] !== letters[i]) cost++;
    if (cost < bestCost) { best = name; bestCost = cost; }
  }
  return best || (n ? letters[0] : "p");
}

/** Divide as fotos em linhas (programação dinâmica: poucas fotos fora do formato, linhas de 2–3). */
export function autoRows(photos) {
  const o = photos.map(orient), n = o.length;
  const cost = Array(n + 1).fill(Infinity), take = Array(n + 1).fill(1);
  cost[0] = 0;
  for (let i = 1; i <= n; i++) {
    for (let k = 1; k <= Math.min(4, i); k++) {
      const letters = o.slice(i - k, i).join("");
      const lay = bestLayout(letters);
      let miss = 0;
      for (let j = 0; j < k; j++) if (lay[j] !== letters[j]) miss++;
      const c = cost[i - k] + miss * 10 + (k === 1 ? 4 : k === 4 ? 2 : 0);
      if (c < cost[i]) { cost[i] = c; take[i] = k; }
    }
  }
  const rows = [];
  for (let i = n; i > 0; i -= take[i]) rows.unshift(bestLayout(o.slice(i - take[i], i).join("")));
  return rows;
}

/** Linhas que valem para a galeria (as manuais só se baterem com o número de fotos). */
export function rowsFor(block) {
  const photos = block.photos || [];
  if (!block.auto && Array.isArray(block.rows)) {
    const total = block.rows.reduce((s, r) => s + (FRAC[r] ? r.length : 1e9), 0);
    if (total === photos.length) return block.rows;
  }
  return autoRows(photos);
}

/* --- Utilidades de texto ------------------------------------------------- */
export function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#x27;")
    .replace(/ /g, "&nbsp;");
}

export function slug(text) {
  return String(text || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
}

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** Texto de uma data configurável: {mode: off|today|fixed|text, value, text, prefix, format}. */
export function dateText(d, today) {
  if (!d || d.mode === "off" || !d.mode) return "";
  const prefix = d.prefix ? String(d.prefix) : "";
  if (d.mode === "text") return d.text ? prefix + d.text : "";
  const iso = d.mode === "today" ? today : d.value;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!m) return "";
  const [, y, mo, da] = m;
  const out = d.format === "short" ? `${da}/${mo}/${y}` : `${Number(da)} de ${MONTHS[Number(mo) - 1]} de ${y}`;
  return prefix + out;
}

function paragraphs(text) {
  return String(text || "").split(/\n{2,}/).map((t) => t.trim()).filter(Boolean);
}

function linkify(escaped) {
  return escaped.replace(/https?:\/\/[^\s<]+/g, (u) => {
    const tail = /[.,;:!?)]+$/.exec(u);
    const url = tail ? u.slice(0, -tail[0].length) : u;
    return `<a href="${url}" target="_blank" rel="noopener">${url}</a>${tail ? tail[0] : ""}`;
  });
}

const safeHref = (h) => {
  const t = String(h || "").trim();
  return /^(https?:\/\/|mailto:|tel:|#|\/|\.\/|[\w-]+\.html?$)/i.test(t) ? t : /^[\w.-]+\.[a-z]{2,}/i.test(t) ? "https://" + t : "";
};

/* --- Vídeos -------------------------------------------------------------- */
export const RATIOS = { "16 / 9": "16:9 (horizontal)", "9 / 16": "9:16 (vertical)", "1 / 1": "1:1 (quadrado)", "4 / 5": "4:5 (retrato)" };

/** Entende o link colado e devolve como incorporar: {kind, src, ratio, max}. */
export function parseVideo(url) {
  const u = String(url || "").trim();
  if (!u) return null;
  let m;
  if ((m = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|live\/)|youtu\.be\/)([\w-]{11})/.exec(u)))
    return { kind: "youtube", src: `https://www.youtube-nocookie.com/embed/${m[1]}?rel=0`, ratio: "16 / 9" };
  if ((m = /youtube\.com\/shorts\/([\w-]{11})/.exec(u)))
    return { kind: "youtube", src: `https://www.youtube-nocookie.com/embed/${m[1]}?rel=0`, ratio: "9 / 16", max: "420px" };
  if ((m = /vimeo\.com\/(?:video\/)?(\d+)(?:\/([0-9a-f]+))?/i.exec(u)))
    return { kind: "vimeo", src: `https://player.vimeo.com/video/${m[1]}?dnt=1${m[2] ? "&h=" + m[2] : ""}`, ratio: "16 / 9" };
  if ((m = /instagram\.com\/(?:[\w.]+\/)?(reel|reels|p|tv)\/([\w-]+)/i.exec(u)))
    return { kind: "instagram", src: `https://www.instagram.com/${m[1] === "reels" ? "reel" : m[1]}/${m[2]}/embed`, ratio: "9 / 16", max: "420px" };
  if ((m = /tiktok\.com\/@[\w.]+\/video\/(\d+)/i.exec(u)))
    return { kind: "tiktok", src: `https://www.tiktok.com/embed/v2/${m[1]}`, ratio: "9 / 16", max: "420px" };
  if (/\.(mp4|webm|mov)(\?|$)/i.test(u) && /^(https?:\/\/|assets\/)/i.test(u)) return { kind: "file", src: u, ratio: "16 / 9" };
  return null;
}

/* --- Imagens ------------------------------------------------------------- */
function srcFor(ws, limit) {
  const ok = ws.filter((w) => w <= limit);
  return ok.length ? Math.max(...ok) : Math.min(...ws);
}

function tile(p, frac, res) {
  const ws = (p.ws && p.ws.length ? p.ws : DEFAULT_WS).slice().sort((a, b) => a - b);
  const ext = p.ext || "webp";
  const path = (w) => `assets/photos/${p.id}-${w}w.${ext}`;
  const sizes = `(max-width: 767px) ${Math.round(86 * frac)}vw, ${Math.round(60 * frac)}vw`;
  const srcset = ws.map((w) => `${res(path(w))} ${w}w`).join(", ");
  return `<a class="tile" href="${res(path(Math.max(...ws)))}"><img src="${res(path(srcFor(ws, 800)))}" srcset="${srcset}" sizes="${sizes}" ` +
    `width="${p.w}" height="${p.h}" alt="${esc(p.alt)}" loading="lazy" decoding="async"></a>`;
}

function imageParts(img, ws0, res) {
  const ws = (img.ws && img.ws.length ? img.ws : ws0).slice().sort((a, b) => a - b);
  const ext = img.ext || "webp";
  const path = (w) => `assets/img/${img.base}-${w}w.${ext}`;
  return {
    src: res(path(srcFor(ws, 1024))),
    srcset: ws.map((w) => `${res(path(w))} ${w}w`).join(", "),
  };
}

/* --- Página -------------------------------------------------------------- */
const TEXT_TYPES = new Set(["heading", "text", "button", "date"]);

export function minifyCss(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ").replace(/\s*([{};,])\s*/g, "$1").replace(/;}/g, "}").trim();
}

const COLOR = /^#[0-9a-f]{3,8}$/i;

function themeCss(content) {
  const t = content.theme || {}, h = content.hero || {};
  const map = { ink: "--color-ink", body: "--color-body", surface: "--color-surface", button: "--color-button",
    buttonText: "--color-button-text", link: "--color-link", heroText: "--color-hero-text", heroFallback: "--color-hero-fallback" };
  const out = [];
  for (const [k, v] of Object.entries(map)) if (typeof t[k] === "string" && COLOR.test(t[k])) out.push(`${v}:${t[k]}`);
  if (typeof h.shade === "number" && h.shade >= 0 && h.shade <= 2 && h.shade !== 1) out.push(`--hero-shade:${h.shade}`);
  if (typeof h.focus === "string" && /^\d{1,3}(\.\d+)?% \d{1,3}(\.\d+)?%$/.test(h.focus) && h.focus !== DEFAULT_FOCUS) out.push(`--hero-focus:${h.focus}`);
  return out.length ? `:root{${out.join(";")}}` : "";
}

/** Ids de âncora: usa o que está salvo e gera (sem repetir) para os títulos que não têm. */
function assignIds(blocks) {
  const used = new Set(blocks.filter((b) => b.type === "heading" && b.id).map((b) => b.id));
  for (const b of blocks) if (b.type === "contact") { used.add(b.id || "contato"); used.add(b.sectionId || "contato-secao"); }
  const ids = new Map();
  for (const b of blocks) {
    if (b.type !== "heading") continue;
    if (b.id) { ids.set(b, b.id); continue; }
    if (b.level !== 2) continue;
    const base = slug(b.text) || "secao";
    let id = base, n = 2;
    while (used.has(id)) id = `${base}-${n++}`;
    used.add(id);
    ids.set(b, id);
  }
  return ids;
}

/**
 * @param content  o conteúdo (content/site.json)
 * @param opts     css (texto do styles.css), today (AAAA-MM-DD), resolve (caminho -> url), preview, build
 */
export function renderPage(content, opts = {}) {
  const res = opts.resolve || ((p) => p);
  const site = content.site || {}, hero = content.hero || {};
  const blocks = (content.blocks || []).filter((b) => b && !b.hidden);
  const ids = assignIds(blocks);
  const today = opts.today || "";

  /* grupos: textos seguidos viram uma única <section class="text"> (um título h2 abre uma nova) */
  const groups = [];
  for (const b of blocks) {
    if (TEXT_TYPES.has(b.type)) {
      const last = groups[groups.length - 1];
      const join = last && last.kind === "text" && (b.joinPrev === true || (b.joinPrev !== false && !(b.type === "heading" && b.level === 2)));
      if (join) last.items.push(b);
      else groups.push({ kind: "text", items: [b] });
    } else groups.push({ kind: b.type, items: [b] });
  }

  const textSection = (g, i) => {
    const cls = ["text"];
    if (i === 0) cls.push("text--space-top");
    const next = groups[i + 1];
    if (!next || next.kind === "contact") cls.push("text--space-bottom");
    const lines = [];
    for (const b of g.items) {
      if (b.type === "heading") {
        const tag = b.level === 3 ? "h3" : "h2";
        const text = String(b.text || "").replace(/[  ]+([?])$/, " $1");
        const attrs = (ids.get(b) ? ` id="${esc(ids.get(b))}"` : "") + (b.centered ? ' class="is-centered"' : "");
        lines.push(`<${tag}${attrs}>${esc(text)}</${tag}>`);
      } else if (b.type === "text") {
        for (const p of paragraphs(b.text)) lines.push(`<p${b.centered ? ' class="is-centered"' : ""}>${linkify(esc(p))}</p>`);
      } else if (b.type === "button") {
        const href = safeHref(b.href);
        if (b.label && href) lines.push(buttonHtml(b.label, href, b.newTab !== false));
      } else if (b.type === "date") {
        const t = dateText(b, today);
        if (t) lines.push(`<p class="date${b.centered ? " is-centered" : ""}">${esc(t)}</p>`);
      }
    }
    if (!lines.length) return "";
    return `<section class="${cls.join(" ")}">\n        ${lines.join("\n        ")}\n      </section>`;
  };

  const gallerySection = (b) => {
    const rows = rowsFor(b);
    if (!(b.photos || []).length) return "";
    let k = 0;
    const mosaics = rows.map((lay) => {
      const items = [];
      for (let j = 0; j < lay.length; j++) items.push(tile(b.photos[k++], FRAC[lay][j], res));
      return `<div class="mosaic mosaic--${lay}">\n            ${items.join("\n            ")}\n          </div>`;
    });
    return `<section class="gallery">\n        <div class="gallery__list">\n          ${mosaics.join("\n          ")}\n        </div>\n      </section>`;
  };

  const mediaSection = (b) => {
    const v = parseVideo(b.file || b.url);
    if (!v) return "";
    const ratio = b.ratio && RATIOS[b.ratio] ? b.ratio : v.ratio;
    const vertical = ratio === "9 / 16" || ratio === "4 / 5";
    const max = v.max || (vertical ? "420px" : "");
    const style = `--ratio:${ratio}` + (max ? `;--max:${max}` : "");
    const inner = v.kind === "file"
      ? `<video controls playsinline preload="metadata" src="${esc(res(v.src))}"></video>`
      : `<iframe src="${esc(v.src)}" title="${esc(b.title || "Vídeo")}" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"${v.kind === "instagram" || v.kind === "tiktok" ? ' scrolling="no"' : ""}></iframe>`;
    const cap = b.caption ? `\n        <p class="media__caption">${esc(b.caption)}</p>` : "";
    return `<section class="media">\n        <div class="media__frame" style="${style}">\n          ${inner}\n        </div>${cap}\n      </section>`;
  };

  const contactSection = (b) => {
    const content_ = [`<h2 id="${esc(b.id || "contato")}">${esc(b.title || "")}</h2>`];
    for (const p of paragraphs(b.text)) content_.push(`<p>${linkify(esc(p))}</p>`);
    const href = b.button && safeHref(b.button.href);
    if (b.button && b.button.label && href) content_.push(buttonHtml(b.button.label, href, b.button.newTab !== false));
    let img = "";
    if (b.image) {
      const ip = imageParts(b.image, CONTACT_WS, res);
      img = `\n        <img class="contact__image" src="${ip.src}" srcset="${ip.srcset}" sizes="(max-width: 767px) 100vw, 50vw" width="${b.image.w}" height="${b.image.h}" alt="${esc(b.image.alt || "")}" loading="lazy" decoding="async">`;
    }
    return `<section class="contact${img ? "" : " contact--no-image"}" id="${esc(b.sectionId || "contato-secao")}">\n        <div class="contact__content text">\n          ${content_.join("\n          ")}\n        </div>${img}\n      </section>`;
  };

  const sections = groups.map((g, i) => {
    const b = g.items[0];
    switch (g.kind) {
      case "text": return textSection(g, i);
      case "gallery": return gallerySection(b);
      case "video": return mediaSection(b);
      case "contact": return contactSection(b);
      case "spacer": return `<div class="spacer" style="height:${Math.max(0, Math.min(400, Number(b.size) || 40))}px" aria-hidden="true"></div>`;
      default: return "";
    }
  }).filter(Boolean);

  /* hero */
  const hp = imageParts(hero.image || { base: "hero" }, HERO_WS, res);
  const hDate = esc(dateText(hero.date, today));
  const heroSub = (hero.subtitle || hDate)
    ? `\n        <p class="hero__subtitle">${esc(hero.subtitle || "")}${hDate ? `${hero.subtitle ? "<br>" : ""}<span class="hero__date">${hDate}</span>` : ""}</p>` : "";
  const firstH2 = blocks.find((b) => b.type === "heading" && ids.get(b));
  const hintId = hero.hintTarget && blocks.some((b) => ids.get(b) === hero.hintTarget) ? hero.hintTarget : firstH2 && ids.get(firstH2);
  const hint = hero.showHint !== false && hintId ? `\n      <a class="hero__hint" href="#${esc(hintId)}" aria-label="Rolar para baixo"></a>` : "";
  const heroHtml = `<header class="hero">\n      <img class="hero__image" src="${hp.src}" srcset="${hp.srcset}" sizes="100vw" width="${(hero.image || {}).w || 2000}" height="${(hero.image || {}).h || 2667}" alt="${esc(hero.alt || "")}" fetchpriority="high" decoding="async">\n` +
    `      <div class="hero__text">\n        <h1 class="hero__title">${esc(hero.title || "")}</h1>${heroSub}\n      </div>${hint}\n    </header>`;

  /* cabeça */
  const base = (site.url || "").replace(/\/?$/, "/");
  const og = `${base}assets/img/${site.ogImage || "og-cover.jpg"}`;
  const css = themeCssJoin(opts.css || "", content);
  const NL = "\n";
  const head = [
    "<!DOCTYPE html>", `<html lang="${esc(site.lang || "pt-BR")}">`, "<head>",
    '  <meta charset="utf-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1">',
    `  <title>${esc(site.title)}</title>`,
    `  <meta name="description" content="${esc(site.description)}">`,
    `  <meta property="og:title" content="${esc(site.title)}">`,
    '  <meta property="og:type" content="website">',
    `  <meta property="og:description" content="${esc(site.shareDescription || site.description)}">`,
    `  <meta property="og:image" content="${esc(og)}">`,
    '  <meta name="twitter:card" content="summary_large_image">',
    ...(opts.build ? [`  <meta name="build" content="${esc(opts.build)}">`] : []),
    `  <link rel="icon" type="image/png" href="assets/img/${esc(site.favicon || "favicon.png")}">`,
    '  <script>history.scrollRestoration="manual"</script>',
    `  <link rel="preload" as="image" href="${hp.src}" imagesrcset="${hp.srcset}" imagesizes="100vw" fetchpriority="high">`,
    '  <link rel="preload" as="font" type="font/woff2" href="assets/fonts/bebas-neue-400.woff2" crossorigin>',
    '  <link rel="preload" as="font" type="font/woff2" href="assets/fonts/anonymous-pro-400.woff2" crossorigin>',
  ].join(NL) + NL + "  " + `<style>${css}</style>` + NL +
    "<noscript><style>.splash{display:none}</style></noscript>" + NL + "  </head>" + NL + "<body>" + NL;

  const splash = opts.preview ? "" :
    '    <div class="splash" role="status" aria-label="Carregando">\n      <div class="splash__bg"></div>\n      <div class="splash__content">\n        <div class="splash__bar">\n          <div class="splash__clip"><div class="splash__fill"></div></div>\n        </div>\n      </div>\n    </div>\n\n';

  const tail = '\n    <button class="to-top is-hidden" type="button" aria-label="Voltar ao topo">\n      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 15l7-7 7 7"/></svg>\n    </button>\n\n' +
    '    <dialog class="lightbox" aria-label="Visualização ampliada">\n      <button class="lightbox__close" type="button" aria-label="Fechar">&times;</button>\n      <button class="lightbox__nav lightbox__nav--prev" type="button" aria-label="Foto anterior">&#8249;</button>\n      <img class="lightbox__image" alt="">\n      <button class="lightbox__nav lightbox__nav--next" type="button" aria-label="Próxima foto">&#8250;</button>\n    </dialog>\n\n' +
    '    <script src="js/main.min.js" defer></script>\n</body>\n</html>\n';

  return head + splash + "    " + heroHtml + "\n    <main>\n      " + sections.join("\n      ") + "\n    </main>\n" + tail;
}

function themeCssJoin(css, content) {
  return minifyCss(css).replace(/\.\.\/assets\//g, "assets/") + themeCss(content);
}

function buttonHtml(label, href, newTab) {
  return `<p class="button-row"><a class="button" href="${esc(href)}"${newTab ? ' target="_blank" rel="noopener"' : ""}>${esc(label)}</a></p>`;
}

/** Lista dos arquivos de imagem/vídeo que o conteúdo usa (para apagar os que sobraram). */
export function usedAssets(content) {
  const out = new Set();
  const add = (dir, base, ws, ext) => ws.forEach((w) => out.add(`assets/${dir}/${base}-${w}w.${ext || "webp"}`));
  const h = content.hero && content.hero.image;
  if (h) add("img", h.base, h.ws || HERO_WS, h.ext);
  for (const b of content.blocks || []) {
    if (b.type === "gallery") for (const p of b.photos || []) add("photos", p.id, p.ws || DEFAULT_WS, p.ext);
    if (b.type === "contact" && b.image) add("img", b.image.base, b.image.ws || CONTACT_WS, b.image.ext);
    if (b.type === "video" && b.file) out.add(b.file);
  }
  const s = content.site || {};
  out.add(`assets/img/${s.ogImage || "og-cover.jpg"}`);
  out.add(`assets/img/${s.favicon || "favicon.png"}`);
  return out;
}
