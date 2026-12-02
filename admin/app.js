// Painel de edição do portfólio. Tudo roda no navegador: edita o conteúdo, mostra a prévia
// e publica no GitHub (um commit só), que atualiza o site sozinho.
import { renderPage, parseVideo, usedAssets, dateText, rowsFor, autoRows, bestLayout, orient, FRAC, LAYOUT_NAMES, RATIOS, DEFAULT_WS, HERO_WS, CONTACT_WS } from "./render.js";
import { GitHub, GitError } from "./github.js";
import { open } from "./vault.js";
import { makeVariants, makeCover, blobToBase64, stamp, MAX_VIDEO_MB } from "./images.js";

/* ---------- utilidades ---------- */
const $ = (s, r = document) => r.querySelector(s);
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "value" || k === "checked" || k === "disabled" || k === "selected") e[k] = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) e.append(kid.nodeType ? kid : document.createTextNode(kid));
  return e;
}
const todayIso = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const pretty = (n, one, many) => `${n} ${n === 1 ? one : many}`;

let toastTimer;
function toast(msg, bad = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.toggle("is-bad", bad);
  t.classList.add("is-on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("is-on"), bad ? 6000 : 2600);
}

/* ---------- estado ---------- */
const S = {
  gh: null, repo: "", content: null, savedJson: "", loadedText: "", css: "",
  pending: new Map(),     // caminho -> {blob, url, uploaded}
  undo: [], lastJson: "", lastTouch: 0,
  open: new Set(), tab: "page", device: "phone", busy: false,
};

const strip = (c) => JSON.stringify(c, (k, v) => (k === "_k" ? undefined : v), 1) + "\n";
const keyOf = () => "k" + Math.random().toString(36).slice(2, 9);
const blockUrl = (path) => (S.pending.get(path) ? S.pending.get(path).url : `../${path}`);

function prepare(content) {
  content.theme ||= {};
  content.site ||= {};
  content.hero ||= {};
  content.blocks ||= [];
  for (const b of content.blocks) b._k ||= keyOf();
  return content;
}

function isDirty() {
  if (!S.content) return false;
  if (strip(S.content) !== S.savedJson) return true;
  const used = usedAssets(S.content);
  return [...S.pending].some(([p, f]) => !f.uploaded && used.has(p));
}

/** Chamado a cada alteração: guarda o passo para Desfazer, atualiza a prévia e o botão Publicar. */
function touch(structural = false) {
  const now = Date.now();
  if (structural || now - S.lastTouch > 1200) { S.undo.push(S.lastJson); if (S.undo.length > 60) S.undo.shift(); }
  S.lastTouch = structural ? 0 : now;
  S.lastJson = JSON.stringify(S.content);
  refreshBar();
  schedulePreview();
}

function undo() {
  if (!S.undo.length) return;
  S.content = JSON.parse(S.undo.pop());
  S.lastJson = JSON.stringify(S.content);
  S.lastTouch = 0;
  renderEditor(); refreshBar(); schedulePreview();
}

/* ---------- login ---------- */
async function loadVault() {
  const r = await fetch(`vault.json?cb=${Date.now()}`, { cache: "no-store" });
  if (!r.ok) return null;
  return r.json();
}

function showLogin(msg = "") {
  S.gh = null;
  const user = h("input", { type: "text", autocomplete: "username", autocapitalize: "none", spellcheck: "false", "aria-label": "Usuário" });
  const pass = h("input", { type: "password", autocomplete: "current-password", "aria-label": "Senha" });
  const keep = h("input", { type: "checkbox", checked: true });
  const err = h("div", { class: "err", role: "alert" }, msg);
  const btn = h("button", { class: "btn btn--primary", style: "width:100%;padding:11px", type: "submit" }, "Entrar");
  const form = h("form", { class: "panel login__box" },
    field("Usuário", user), field("Senha", pass),
    h("label", { class: "check" }, keep, "Manter conectado neste aparelho"),
    h("div", { style: "margin-top:16px" }, btn), err);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.textContent = "";
    if (!user.value.trim() || !pass.value) { err.textContent = "Digite o usuário e a senha."; return; }
    btn.disabled = true; btn.textContent = "Entrando…";
    try {
      const vault = await loadVault();
      if (!vault) throw new Error("O acesso ainda não foi configurado.");
      const access = await open(user.value, pass.value, vault);
      const gh = new GitHub(access.token, access.repo);
      await gh.check();
      (keep.checked ? localStorage : sessionStorage).setItem("af_session", JSON.stringify(access));
      (keep.checked ? sessionStorage : localStorage).removeItem("af_session");
      await start(gh);
    } catch (e2) {
      err.textContent = e2.message;
      btn.disabled = false; btn.textContent = "Entrar";
    }
  });
  $("#app").replaceChildren(h("div", { class: "login" }, h("h1", {}, "Painel do site"), h("p", {}, "Entre para editar fotos, vídeos e textos."), form));
  user.focus();
}

/* ---------- início ---------- */
async function start(gh) {
  S.gh = gh; S.repo = gh.repo;
  const app = $("#app");
  app.replaceChildren(h("div", { class: "login" }, h("p", {}, "Carregando o site…")));
  try {
    const [text, css] = await Promise.all([gh.getText("content/site.json"), gh.getText("css/styles.css")]);
    S.css = css;
    S.loadedText = text;
    S.content = prepare(JSON.parse(text));
  } catch (e) {
    localStorage.removeItem("af_session"); sessionStorage.removeItem("af_session");
    return showLogin(e.message);
  }
  S.savedJson = strip(S.content);
  S.lastJson = JSON.stringify(S.content);
  S.undo = []; S.pending.clear(); S.open.clear();
  buildShell();
  renderEditor();
  refreshBar();
  schedulePreview(0);
}

/* ---------- estrutura da tela ---------- */
let bar = {};
function buildShell() {
  const undoBtn = h("button", { class: "btn btn--small", onclick: undo, title: "Desfazer" }, "↶ Desfazer");
  const publish = h("button", { class: "btn btn--primary", onclick: openPublish }, "Publicar");
  const seeBtn = h("button", { class: "btn btn--small mobile-switch", onclick: () => document.body.classList.add("show-preview") }, "👁 Ver página");
  const tabs = h("div", { class: "tabs", role: "tablist" });
  for (const [id, label] of [["page", "Página"], ["look", "Aparência"], ["site", "Site"]]) {
    tabs.append(h("button", { class: "tab", role: "tab", "data-tab": id, "aria-selected": String(S.tab === id), onclick: () => { S.tab = id; for (const t of tabs.children) t.setAttribute("aria-selected", String(t.dataset.tab === id)); renderEditor(); } }, label));
  }
  const scroll = h("div", { class: "scroll", id: "scroll" });
  const frame = h("iframe", { class: "preview__frame", title: "Prévia da página", sandbox: "allow-scripts allow-popups allow-popups-to-escape-sandbox" });
  const phone = h("button", { class: "btn btn--small", onclick: () => setDevice("phone") }, "Celular");
  const desk = h("button", { class: "btn btn--small", onclick: () => setDevice("desk") }, "Computador");
  const prev = h("section", { class: "preview" + (S.device === "phone" ? " is-phone" : "") },
    h("div", { class: "preview__bar" }, h("span", {}, "Prévia (o que você vê aqui é o que vai ao ar)"), phone, desk,
      h("button", { class: "btn btn--small mobile-switch", onclick: () => document.body.classList.remove("show-preview") }, "✎ Editar")),
    h("div", { class: "preview__stage" }, frame));
  $("#app").replaceChildren(h("div", { class: "shell" },
    h("section", { class: "editor" },
      h("div", { class: "topbar" }, h("h1", {}, "Painel · Aquela Filmmaker"), undoBtn, seeBtn,
        h("a", { class: "btn btn--small", href: S.content.site.url || "../", target: "_blank", rel: "noopener" }, "Abrir site"),
        h("button", { class: "btn btn--small", onclick: logout }, "Sair"), publish),
      tabs, scroll),
    prev));
  bar = { undoBtn, publish, scroll, frame, prev };
  window.addEventListener("message", (e) => { if (e.source === frame.contentWindow && e.data && typeof e.data.scrollY === "number") previewScroll = e.data.scrollY; });
}

function setDevice(d) { S.device = d; bar.prev.classList.toggle("is-phone", d === "phone"); }

function refreshBar() {
  if (!bar.publish) return;
  const dirty = isDirty();
  bar.publish.disabled = !dirty || S.busy;
  bar.publish.textContent = dirty ? "Publicar alterações" : "Publicado ✔";
  bar.undoBtn.disabled = !S.undo.length;
}

function logout() {
  if (isDirty() && !confirm("Há alterações que ainda não foram publicadas. Sair mesmo assim?")) return;
  localStorage.removeItem("af_session"); sessionStorage.removeItem("af_session");
  S.content = null;
  showLogin();
}
window.addEventListener("beforeunload", (e) => { if (isDirty()) { e.preventDefault(); e.returnValue = ""; } });

/* ---------- prévia ---------- */
let previewTimer, previewScroll = 0;
function schedulePreview(delay = 500) { clearTimeout(previewTimer); previewTimer = setTimeout(renderPreview, delay); }
const BASE_HREF = new URL("../", location.href).href;
const PREVIEW_SCRIPT = `<script>(function(){var y=%Y%;addEventListener("load",function(){if(y)scrollTo({top:y,behavior:"instant"})});
addEventListener("scroll",function(){parent.postMessage({scrollY:scrollY},"*")},{passive:true});
document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest('a[href^="#"]');if(a){e.preventDefault();var t=document.getElementById(a.getAttribute("href").slice(1));if(t)t.scrollIntoView({behavior:"smooth"})}})})()<\/script>`;

function renderPreview() {
  if (!S.content || !bar.frame) return;
  try {
    const html = renderPage(S.content, {
      css: S.css, today: todayIso(), preview: true,
      resolve: (p) => (S.pending.get(p) ? S.pending.get(p).url : p),
    });
    bar.frame.srcdoc = html.replace("<head>", `<head>\n  <base href="${BASE_HREF}">`).replace("</body>", PREVIEW_SCRIPT.replace("%Y%", Math.round(previewScroll)) + "\n</body>");
  } catch (e) { toast("A prévia falhou: " + e.message, true); }
}

/* ---------- editor ---------- */
function renderEditor() {
  const root = bar.scroll;
  const top = root.scrollTop;
  root.replaceChildren(...({ page: pageTab, look: lookTab, site: siteTab }[S.tab])());
  root.scrollTop = top;
}

const KINDS = {
  heading: ["Título", "Título ou subtítulo"],
  text: ["Texto", "Parágrafos"],
  gallery: ["Fotos", "Galeria de fotos"],
  video: ["Vídeo", "YouTube, Instagram, MP4…"],
  button: ["Botão", "Link em destaque"],
  date: ["Data", "Fixa ou automática"],
  spacer: ["Espaço", "Respiro entre blocos"],
  contact: ["Contato", "Texto + foto lateral"],
};

function newBlock(type) {
  const b = { type, _k: keyOf() };
  if (type === "heading") Object.assign(b, { level: 2, text: "NOVO TÍTULO", centered: false });
  if (type === "text") b.text = "Escreva aqui o seu texto.";
  if (type === "gallery") Object.assign(b, { auto: true, photos: [], rows: [] });
  if (type === "video") Object.assign(b, { url: "", ratio: "", caption: "" });
  if (type === "button") Object.assign(b, { label: "BOTÃO", href: "https://", newTab: true });
  if (type === "date") Object.assign(b, { mode: "today", prefix: "Atualizado em ", format: "long", value: todayIso(), text: "" });
  if (type === "spacer") b.size = 60;
  if (type === "contact") Object.assign(b, { id: "contato", sectionId: "contato-secao", title: "CONTATO", text: "Ficou interessado? Chama no direct.", button: { label: "CHAMAR NO DIRECT", href: "https://", newTab: true }, image: null });
  return b;
}

function summary(b) {
  switch (b.type) {
    case "heading": return b.text || "(vazio)";
    case "text": return (b.text || "").replace(/\s+/g, " ").slice(0, 80) || "(vazio)";
    case "gallery": return pretty((b.photos || []).length, "foto", "fotos");
    case "video": return b.file ? "Vídeo enviado (MP4)" : b.url || "(cole um link)";
    case "button": return b.label || "(sem texto)";
    case "date": return dateText(b, todayIso()) || "(sem data)";
    case "spacer": return `${b.size || 0}px`;
    case "contact": return b.title || "Contato";
  }
  return "";
}

function pageTab() {
  const out = [heroCard()];
  const blocks = S.content.blocks;
  out.push(adder(0));
  blocks.forEach((b, i) => { out.push(blockCard(b, i)); out.push(adder(i + 1)); });
  return out;
}

let pickerAt = -1;
function adder(index) {
  if (pickerAt === index) {
    return h("div", { class: "picker" }, Object.entries(KINDS).map(([type, [name, sub]]) =>
      h("button", { class: "btn", onclick: () => { const b = newBlock(type); S.content.blocks.splice(index, 0, b); S.open.add(b._k); pickerAt = -1; touch(true); renderEditor(); } }, name, h("small", {}, sub))),
      h("button", { class: "btn btn--small", onclick: () => { pickerAt = -1; renderEditor(); } }, "Cancelar"));
  }
  return h("div", { class: "add" }, h("button", { onclick: () => { pickerAt = index; renderEditor(); }, "aria-label": "Adicionar bloco aqui" }, "＋ Adicionar bloco"));
}

function move(i, to) {
  const a = S.content.blocks;
  if (to < 0 || to >= a.length) return;
  const [b] = a.splice(i, 1); a.splice(to, 0, b);
  touch(true); renderEditor();
}

let dragFrom = -1;
function blockCard(b, i) {
  const open = S.open.has(b._k);
  const total = S.content.blocks.length;
  const card = h("div", { class: "card" + (b.hidden ? " is-hidden-block" : ""), "data-k": b._k });
  const grip = h("span", { class: "card__grip", title: "Arraste para mudar a ordem", "aria-hidden": "true" }, "⠿");
  grip.addEventListener("pointerdown", () => { card.draggable = true; });
  card.addEventListener("dragstart", (e) => { dragFrom = i; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(i)); });
  card.addEventListener("dragend", () => { card.draggable = false; dragFrom = -1; document.querySelectorAll(".is-dragover").forEach((x) => x.classList.remove("is-dragover")); });
  card.addEventListener("dragover", (e) => { if (dragFrom >= 0) { e.preventDefault(); card.classList.add("is-dragover"); } });
  card.addEventListener("dragleave", () => card.classList.remove("is-dragover"));
  card.addEventListener("drop", (e) => { e.preventDefault(); if (dragFrom >= 0 && dragFrom !== i) move(dragFrom, i); });
  const thumbs = b.type === "gallery" && !open && b.photos.length
    ? h("span", { class: "card__thumbs" }, b.photos.slice(0, 4).map((p) => h("img", { src: photoThumb(p), alt: "", loading: "lazy" }))) : null;
  card.append(h("div", { class: "card__head" }, grip,
    h("button", { class: "card__title", "aria-expanded": String(open), onclick: () => { open ? S.open.delete(b._k) : S.open.add(b._k); renderEditor(); } },
      h("span", { class: "card__kind" }, KINDS[b.type][0]), h("span", { class: "card__sum" }, summary(b)), thumbs),
    h("button", { class: "icon", title: "Subir", "aria-label": "Subir", disabled: i === 0, onclick: () => move(i, i - 1) }, "↑"),
    h("button", { class: "icon", title: "Descer", "aria-label": "Descer", disabled: i === total - 1, onclick: () => move(i, i + 1) }, "↓"),
    h("button", { class: "icon", title: b.hidden ? "Mostrar na página" : "Esconder da página", "aria-label": "Esconder ou mostrar", onclick: () => { b.hidden = !b.hidden; touch(true); renderEditor(); } }, b.hidden ? "🚫" : "👁"),
    h("button", { class: "icon", title: "Duplicar", "aria-label": "Duplicar", onclick: () => { const c = JSON.parse(JSON.stringify(b)); c._k = keyOf(); S.content.blocks.splice(i + 1, 0, c); touch(true); renderEditor(); } }, "⧉"),
    h("button", { class: "icon", title: "Apagar", "aria-label": "Apagar", onclick: () => { if (confirm("Apagar este bloco?")) { S.content.blocks.splice(i, 1); touch(true); renderEditor(); } } }, "✕")));
  if (open) card.append(h("div", { class: "card__body" }, bodyFor(b)));
  return card;
}

/* ----- campos reutilizáveis ----- */
function field(label, input, hint) { return h("label", { class: "field" }, h("span", {}, label), input, hint ? h("small", {}, hint) : null); }
function txt(obj, key, { ph = "", rows = 0, type = "text", after } = {}) {
  const el = rows ? h("textarea", { rows, placeholder: ph }) : h("input", { type, placeholder: ph, autocomplete: "off" });
  el.value = obj[key] ?? "";
  el.addEventListener("input", () => { obj[key] = el.value; touch(); if (after) after(el); updateSummary(el); });
  return el;
}
function updateSummary(el) {
  const card = el.closest(".card"); if (!card) return;
  const b = S.content.blocks.find((x) => x._k === card.dataset.k); if (!b) return;
  const s = card.querySelector(".card__sum"); if (s) s.textContent = summary(b);
}
function chk(label, obj, key, { dflt = false, after } = {}) {
  // dflt: valor quando o campo não existe (true = "ligado por padrão")
  const el = h("input", { type: "checkbox", checked: obj[key] === undefined ? dflt : !!obj[key] });
  el.addEventListener("change", () => { obj[key] = el.checked === dflt ? undefined : el.checked; touch(true); if (after) after(); });
  return h("label", { class: "check" }, el, label);
}
function sel(obj, key, options, { after } = {}) {
  const el = h("select", {}, options.map(([v, l]) => h("option", { value: v, selected: String(obj[key] ?? "") === String(v) }, l)));
  const numeric = typeof options[0][0] === "number";
  el.addEventListener("change", () => { const v = el.value; obj[key] = v === "" ? undefined : numeric ? Number(v) : v; touch(true); if (after) after(); });
  return el;
}
function fileBtn(label, accept, multiple, onFiles, cls = "btn") {
  const input = h("input", { type: "file", accept, multiple, class: "sr", tabindex: "-1" });
  input.addEventListener("change", async () => { const files = [...input.files]; input.value = ""; if (files.length) await onFiles(files); });
  return h("span", {}, input, h("button", { class: cls, type: "button", onclick: () => input.click() }, label));
}
function joinSel(b) {
  const el = h("select", {}, [["", "Automático"], ["true", "Sim, junto do bloco de cima"], ["false", "Não, começa uma seção nova"]].map(([v, l]) => h("option", { value: v, selected: String(b.joinPrev ?? "") === v }, l)));
  el.addEventListener("change", () => { b.joinPrev = el.value === "" ? undefined : el.value === "true"; touch(true); });
  return field("Fica junto do bloco de cima?", el, "No automático, um título grande abre uma seção nova e o resto continua na mesma.");
}

function bodyFor(b) {
  switch (b.type) {
    case "heading": return [
      field("Texto do título", txt(b, "text")),
      h("div", { class: "row" }, field("Tamanho", sel(b, "level", [[2, "Título grande"], [3, "Subtítulo"]])), chk("Centralizado", b, "centered")),
      joinSel(b),
      h("details", { style: "margin-top:10px" }, h("summary", { class: "hint" }, "Avançado"),
        field("Âncora (id do link)", txt(b, "id", { ph: "automática" }), "Usada em links como #futebol. Deixe vazio para gerar sozinha.")),
    ];
    case "text": return [field("Texto", txt(b, "text", { rows: 6 }), "Linha em branco separa parágrafos. Links (https://…) viram clicáveis."), chk("Centralizado", b, "centered"), joinSel(b)];
    case "button": return [
      h("div", { class: "row" }, field("Texto do botão", txt(b, "label")), field("Link", txt(b, "href", { type: "url", ph: "https://…" }))),
      chk("Abrir em outra aba", b, "newTab"), joinSel(b)];
    case "date": return dateFields(b, true);
    case "spacer": {
      const r = h("input", { type: "range", min: 0, max: 300, step: 10, value: b.size ?? 60 });
      r.addEventListener("input", () => { b.size = Number(r.value); touch(); updateSummary(r); });
      return [field("Altura do espaço", r)];
    }
    case "video": return videoFields(b);
    case "gallery": return galleryFields(b);
    case "contact": return contactFields(b);
  }
  return [];
}

function dateFields(d, block) {
  const wrap = h("div");
  const draw = () => {
    wrap.replaceChildren(
      field("Mostrar a data", sel(d, "mode", [["off", "Não mostrar"], ["today", "Data de hoje (atualiza sozinha a cada publicação)"], ["fixed", "Uma data que eu escolher"], ["text", "Texto livre (ex.: Temporada 2026)"]], { after: draw })),
      d.mode === "fixed" ? field("Data", txt(d, "value", { type: "date" })) : null,
      d.mode === "text" ? field("Texto", txt(d, "text")) : null,
      d.mode === "today" || d.mode === "fixed" ? h("div", { class: "row" }, field("Antes da data", txt(d, "prefix", { ph: "Atualizado em " })), field("Formato", sel(d, "format", [["long", "2 de dezembro de 2026"], ["short", "02/12/2026"]]))) : null,
      block ? chk("Centralizado", d, "centered") : null,
      d.mode && d.mode !== "off" ? h("p", { class: "hint" }, "Aparece assim: ", h("b", {}, dateText(d, todayIso()) || "—")) : null);
  };
  draw();
  return block ? [wrap, joinSel(d)] : [wrap];
}

/* ----- vídeo ----- */
function videoFields(b) {
  const status = h("p", { class: "hint" });
  const check = () => {
    const v = parseVideo(b.file || b.url);
    status.className = "hint " + (v ? "ok" : b.url ? "bad" : "");
    status.textContent = v ? `✔ ${{ youtube: "YouTube", vimeo: "Vimeo", instagram: "Instagram", tiktok: "TikTok", file: "Vídeo MP4" }[v.kind]} reconhecido` : b.url ? "Não reconheci esse link. Use o endereço de um vídeo do YouTube, Vimeo, Instagram ou TikTok." : "";
  };
  const url = txt(b, "url", { type: "url", ph: "Cole o link do vídeo (YouTube, Vimeo, Instagram, TikTok)", after: check });
  const upload = fileBtn("Enviar vídeo MP4 do aparelho", "video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov", false, async ([f]) => {
    const mb = f.size / 1048576;
    if (mb > MAX_VIDEO_MB) return toast(`Esse vídeo tem ${mb.toFixed(0)} MB. O máximo é ${MAX_VIDEO_MB} MB — para vídeos maiores, suba no YouTube e cole o link.`, true);
    if (mb > 25 && !confirm(`Vídeo de ${mb.toFixed(0)} MB. Funciona, mas deixa o site mais pesado. Para vídeos grandes o YouTube é melhor. Enviar assim mesmo?`)) return;
    const ext = (/\.(mp4|webm|mov)$/i.exec(f.name) || [".mp4"])[0].toLowerCase();
    const path = `assets/videos/v-${stamp()}${ext}`;
    S.pending.set(path, { blob: f, url: URL.createObjectURL(f) });
    b.file = path; b.url = "";
    touch(true); renderEditor();
  });
  return [
    b.file ? h("p", { class: "hint" }, "Vídeo enviado do aparelho: ", h("b", {}, b.file.split("/").pop()), " ",
      h("button", { class: "btn btn--small", onclick: () => { b.file = undefined; touch(true); renderEditor(); } }, "Trocar por um link")) : field("Link do vídeo", url, "Instagram: copie o link do Reel/post.  YouTube: copie o endereço do vídeo ou do Short."),
    status,
    b.file ? null : h("p", { class: "hint", style: "margin:10px 0 4px" }, "ou"),
    b.file ? null : upload,
    h("div", { class: "row" }, field("Proporção", sel(b, "ratio", [["", "Automática"], ...Object.entries(RATIOS)])), field("Legenda (opcional)", txt(b, "caption"))),
  ].map((x) => { if (x === status) check(); return x; });
}

/* ----- galeria ----- */
const photoPath = (p, w) => `assets/photos/${p.id}-${w}w.${p.ext || "webp"}`;
const photoThumb = (p) => blockUrl(photoPath(p, Math.min(...(p.ws && p.ws.length ? p.ws : DEFAULT_WS))));
const isNew = (p) => { const f = S.pending.get(photoPath(p, Math.min(...(p.ws && p.ws.length ? p.ws : DEFAULT_WS)))); return !!f && !f.uploaded; };

async function addPhotos(b, files) {
  let ok = 0;
  for (const [i, f] of files.entries()) {
    toast(`Preparando foto ${i + 1} de ${files.length}…`);
    try {
      const v = await makeVariants(f, DEFAULT_WS, 0.82);
      const id = "p-" + stamp();
      for (const x of v.variants) S.pending.set(`assets/photos/${id}-${x.w}w.${v.ext}`, { blob: x.blob, url: URL.createObjectURL(x.blob) });
      b.photos.push({ id, alt: "", w: v.w, h: v.h, ws: v.ws, ext: v.ext });
      ok++;
    } catch (e) { toast(`Não consegui usar “${f.name}”: ${e.message}`, true); }
  }
  if (!ok) return;
  if (!b.auto) { b.rows = rowsFor({ ...b, photos: b.photos.slice(0, b.photos.length - ok), auto: false }).concat(autoRows(b.photos.slice(-ok))); }
  touch(true); renderEditor();
  toast(`${pretty(ok, "foto adicionada", "fotos adicionadas")}.`);
}

function removePhoto(b, idx) {
  const rows = rowsFor(b).slice();
  const [p] = b.photos.splice(idx, 1);
  let n = 0;
  for (let r = 0; r < rows.length; r++) {
    if (idx < n + rows[r].length) {
      const letters = b.photos.slice(n, n + rows[r].length - 1).map(orient).join("");
      if (letters) rows[r] = bestLayout(letters); else rows.splice(r, 1);
      break;
    }
    n += rows[r].length;
  }
  b.rows = rows;
  for (const w of p.ws || DEFAULT_WS) { const path = photoPath(p, w), f = S.pending.get(path); if (f && !f.uploaded) { URL.revokeObjectURL(f.url); S.pending.delete(path); } }
  touch(true); renderEditor();
}

function galleryFields(b) {
  const rows = rowsFor(b);
  const out = [
    h("div", { class: "row", style: "margin-top:12px" },
      fileBtn("＋ Adicionar fotos", "image/*", true, (files) => addPhotos(b, files), "btn btn--primary btn--small"),
      h("span", { class: "hint" }, pretty(b.photos.length, "foto", "fotos"))),
    h("label", { class: "check" }, h("input", { type: "checkbox", checked: !!b.auto, onchange: (e) => { b.auto = e.target.checked; if (!b.auto) b.rows = rowsFor({ ...b, auto: true }); touch(true); renderEditor(); } }), "Organizar as linhas automaticamente"),
    h("p", { class: "hint" }, b.auto ? "As fotos se encaixam sozinhas conforme forem horizontais ou verticais." : "Modo manual: escolha o desenho de cada linha."),
  ];
  let k = 0;
  rows.forEach((lay, ri) => {
    const items = [];
    for (let j = 0; j < lay.length; j++) {
      const idx = k++, p = b.photos[idx];
      items.push(h("div", { class: "gal-photo gal-photo--" + orient(p) },
        h("img", { src: photoThumb(p), alt: p.alt, loading: "lazy" }), isNew(p) ? h("span", { class: "gal-photo__new" }, "nova") : null,
        h("div", { class: "gal-photo__bar" },
          h("button", { title: "Mover para trás", "aria-label": "Mover para trás", disabled: idx === 0, onclick: () => swapPhoto(b, idx, idx - 1) }, "◀"),
          h("button", { title: "Descrição da foto (para acessibilidade)", "aria-label": "Descrição", onclick: () => { const v = prompt("Descreva a foto em poucas palavras (ajuda quem usa leitor de tela e o Google):", p.alt || ""); if (v !== null) { p.alt = v; touch(true); renderEditor(); } } }, p.alt ? "✎" : "✎!"),
          h("button", { title: "Remover foto", "aria-label": "Remover foto", onclick: () => removePhoto(b, idx) }, "✕"),
          h("button", { title: "Mover para frente", "aria-label": "Mover para frente", disabled: idx === b.photos.length - 1, onclick: () => swapPhoto(b, idx, idx + 1) }, "▶"))));
    }
    const choices = LAYOUT_NAMES.filter((n) => n.length === lay.length);
    const top = h("div", { class: "gal-row__top" }, `Linha ${ri + 1}`,
      !b.auto && choices.length > 1 ? (() => {
        const s = h("select", {}, choices.map((n) => h("option", { value: n, selected: n === lay }, [...n].map((c) => (c === "l" ? "horizontal" : "vertical")).join(" + "))));
        s.addEventListener("change", () => { const r = rowsFor(b).slice(); r[ri] = s.value; b.rows = r; touch(true); renderEditor(); });
        return s;
      })() : null);
    out.push(h("div", { class: "gal-row" }, top, h("div", { class: "gal-photos" }, items)));
  });
  return out;
}

function swapPhoto(b, i, j) {
  if (j < 0 || j >= b.photos.length) return;
  if (!b.auto) b.rows = rowsFor(b);
  [b.photos[i], b.photos[j]] = [b.photos[j], b.photos[i]];
  touch(true); renderEditor();
}

/* ----- imagem única (hero e contato) ----- */
function imgThumbUrl(img, dir = "img") {
  const w = Math.min(...(img.ws && img.ws.length ? img.ws : [640]));
  return blockUrl(`assets/${dir}/${img.base}-${w}w.${img.ext || "webp"}`);
}
async function replaceImage(target, key, widths, base, q) {
  const [f] = target;
  toast("Preparando a imagem…");
  const v = await makeVariants(f, widths, q);
  const id = `${base}-${stamp()}`;
  for (const x of v.variants) S.pending.set(`assets/img/${id}-${x.w}w.${v.ext}`, { blob: x.blob, url: URL.createObjectURL(x.blob) });
  return { v, id, file: f };
}

function contactFields(b) {
  const imgBox = h("div");
  const drawImg = () => imgBox.replaceChildren(
    b.image ? h("div", { class: "row" }, h("img", { src: imgThumbUrl(b.image), alt: "", style: "width:90px;border-radius:8px" }),
      fileBtn("Trocar foto", "image/*", false, async (fs) => { const r = await replaceImage(fs, "image", CONTACT_WS, "contato", 0.8); b.image = { ...b.image, base: r.id, ws: r.v.ws, w: r.v.w, h: r.v.h, ext: r.v.ext }; touch(true); drawImg(); }, "btn btn--small"),
      h("button", { class: "btn btn--small btn--danger", onclick: () => { b.image = null; touch(true); drawImg(); } }, "Tirar foto"))
      : fileBtn("＋ Foto ao lado do texto", "image/*", false, async (fs) => { const r = await replaceImage(fs, "image", CONTACT_WS, "contato", 0.8); b.image = { base: r.id, ws: r.v.ws, w: r.v.w, h: r.v.h, ext: r.v.ext }; touch(true); drawImg(); }, "btn btn--small"));
  drawImg();
  b.button ||= { label: "", href: "", newTab: true };
  return [field("Título", txt(b, "title")), field("Texto", txt(b, "text", { rows: 4 }), "Linha em branco separa parágrafos."),
    h("div", { class: "row" }, field("Texto do botão", txt(b.button, "label")), field("Link do botão", txt(b.button, "href", { type: "url", ph: "https://…" }))),
    chk("Abrir o botão em outra aba", b.button, "newTab"), h("div", { style: "margin-top:12px" }, imgBox)];
}

/* ----- hero ----- */
function heroCard() {
  const hero = S.content.hero;
  const open = S.open.has("hero");
  hero.date ||= { mode: "off" };
  const card = h("div", { class: "card" });
  card.append(h("div", { class: "card__head" }, h("button", { class: "card__title", "aria-expanded": String(open), onclick: () => { open ? S.open.delete("hero") : S.open.add("hero"); renderEditor(); } },
    h("span", { class: "card__kind" }, "Capa"), h("span", { class: "card__sum" }, hero.title || "(sem título)"))));
  if (!open) return card;
  const dot = h("i");
  const place = () => { const [x, y] = (hero.focus || "50% 50%").split(" "); dot.style.left = x; dot.style.top = y; };
  const focusBox = h("div", { class: "focus", title: "Clique na parte da foto que NÃO pode ficar cortada", onclick: (e) => {
    const r = focusBox.getBoundingClientRect();
    hero.focus = `${Math.round(((e.clientX - r.left) / r.width) * 100)}% ${Math.round(((e.clientY - r.top) / r.height) * 100)}%`;
    place(); touch();
  } }, h("img", { src: imgThumbUrl(hero.image), alt: "" }), dot);
  place();
  const shade = h("input", { type: "range", min: 0, max: 150, step: 5, value: Math.round((hero.shade ?? 1) * 100) });
  shade.addEventListener("input", () => { hero.shade = Number(shade.value) / 100; touch(); });
  card.append(h("div", { class: "card__body" },
    field("Título", txt(hero, "title", { after: () => card.querySelector(".card__sum").textContent = hero.title })),
    field("Subtítulo", txt(hero, "subtitle")),
    ...dateFields(hero.date, false),
    h("div", { class: "row", style: "margin-top:14px; align-items:flex-start" }, focusBox,
      h("div", { style: "flex:1; min-width:180px" },
        h("p", { class: "hint", style: "margin-top:0" }, "Foto de fundo. Clique na foto ao lado para marcar o ponto principal: ele continua visível em qualquer tela."),
        fileBtn("Trocar foto de fundo", "image/*", false, async (fs) => {
          try {
            const r = await replaceImage(fs, "image", HERO_WS, "hero", 0.8);
            hero.image = { base: r.id, ws: r.v.ws, w: r.v.w, h: r.v.h, ext: r.v.ext };
            const cover = await makeCover(r.file, hero.focus || "50% 50%");
            const og = `og-${stamp()}.jpg`;
            S.pending.set(`assets/img/${og}`, { blob: cover, url: URL.createObjectURL(cover) });
            S.content.site.ogImage = og;
            touch(true); renderEditor();
          } catch (e) { toast("Não consegui usar essa foto: " + e.message, true); }
        }, "btn btn--small"))),
    field("Escurecimento atrás do título", shade, "Ajuda a ler o título sobre fotos claras. À esquerda = sem escurecer."),
    chk("Mostrar a setinha “rolar para baixo”", hero, "showHint", { dflt: true }),
    field("Descrição da foto (acessibilidade)", txt(hero, "alt", { ph: "Opcional" }))));
  return card;
}

/* ----- aparência e site ----- */
const COLORS = [["ink", "Títulos", "#000000"], ["body", "Textos", "#111a0b"], ["surface", "Fundo da página", "#ffffff"], ["button", "Botões", "#000000"], ["buttonText", "Texto dos botões", "#ffffff"], ["link", "Links", "#529fc6"], ["heroText", "Texto da capa", "#ffffff"]];
function lookTab() {
  const t = S.content.theme;
  return [h("div", { class: "panel" }, h("h2", { style: "margin:0 0 4px;font-size:16px" }, "Cores"),
    h("p", { class: "hint", style: "margin-top:0" }, "Mudou? A prévia atualiza na hora."),
    COLORS.map(([key, label, def]) => {
      const c = h("input", { type: "color", value: t[key] || def, "aria-label": label });
      const hex = h("input", { type: "text", value: t[key] || def, style: "width:100px", spellcheck: "false" });
      const apply = (v) => { if (/^#[0-9a-f]{6}$/i.test(v)) { c.value = v; hex.value = v; if (v.toLowerCase() === def) delete t[key]; else t[key] = v; touch(); } };
      c.addEventListener("input", () => apply(c.value)); hex.addEventListener("change", () => apply(hex.value.trim()));
      return h("div", { class: "row", style: "margin-top:10px" }, c, hex, h("span", { style: "flex:1" }, label),
        h("button", { class: "btn btn--small", onclick: () => { delete t[key]; touch(true); renderEditor(); } }, "Padrão"));
    }))];
}

function siteTab() {
  const s = S.content.site;
  return [h("div", { class: "panel" },
    field("Título da página (aba do navegador e Google)", txt(s, "title")),
    field("Descrição (Google)", txt(s, "description", { rows: 3 })),
    field("Descrição ao compartilhar (WhatsApp, Instagram)", txt(s, "shareDescription", { rows: 2 }), "A imagem do compartilhamento é feita sozinha a partir da foto da capa."),
    field("Endereço do site", txt(s, "url", { type: "url" }), "Usado para a imagem de compartilhamento. Só mude se o endereço mudar.")),
  ];
}

/* ---------- publicar ---------- */
const modal = () => $("#modal");

function openPublish() {
  const used = usedAssets(S.content);
  const fresh = [...S.pending].filter(([p, f]) => !f.uploaded && used.has(p));
  const photos = new Set(fresh.map(([p]) => p.replace(/-\d+w\.\w+$/, ""))).size;
  const m = modal();
  m.replaceChildren(h("h2", {}, "Publicar alterações?"),
    h("p", {}, "O site será atualizado e fica no ar em cerca de 1 minuto."),
    h("ul", {}, h("li", {}, strip(S.content) !== S.savedJson ? "Textos, ordem e ajustes alterados" : "Sem mudança de texto"), h("li", {}, fresh.length ? `${pretty(photos || fresh.length, "arquivo novo", "arquivos novos")} para enviar (fotos, vídeos)` : "Nenhum arquivo novo")),
    h("div", { class: "actions" }, h("button", { class: "btn", onclick: () => m.close() }, "Cancelar"), h("button", { class: "btn btn--primary", onclick: runPublish }, "Publicar agora")));
  m.showModal();
}

async function runPublish() {
  const m = modal();
  S.busy = true; refreshBar();
  const labels = ["Conferindo o site", "Preparando a página", "Enviando arquivos", "Publicando", "Esperando o site atualizar"];
  const list = h("ul", { class: "steps" }, labels.map((l) => h("li", {}, l)));
  const fill = h("i");
  const status = h("p", { class: "hint" });
  m.replaceChildren(h("h2", {}, "Publicando…"), list, h("div", { class: "bar" }, fill), status);
  const step = (n) => [...list.children].forEach((li, i) => { li.className = i < n ? "is-done" : i === n ? "is-now" : ""; });
  try {
    step(0);
    const head = await S.gh.head();
    const remoteText = await S.gh.getText("content/site.json");
    if (remoteText !== S.loadedText) throw new GitError("O site foi alterado por outra pessoa/aparelho enquanto você editava. Recarregue o painel para pegar a versão nova.", 409);

    step(1);
    const content = JSON.parse(strip(S.content));
    const build = "b" + Date.now().toString(36);
    const html = renderPage(content, { css: S.css, today: todayIso(), build });
    const json = strip(S.content);
    const used = usedAssets(content);
    const files = new Map([["content/site.json", { text: json }], ["index.html", { text: html }]]);
    const uploading = [];
    for (const [path, f] of S.pending) if (!f.uploaded && used.has(path)) { files.set(path, { base64: await blobToBase64(f.blob) }); uploading.push(path); }
    const existing = await S.gh.listFiles(head.tree);
    const managed = /^assets\/(photos\/|videos\/|img\/(hero|contato|og)-)/;
    const deletes = existing.filter((p) => managed.test(p) && !used.has(p));

    step(2);
    const message = `Painel: atualiza o site${uploading.length ? ` (+${uploading.length} arquivos)` : ""}${deletes.length ? ` (−${deletes.length})` : ""}`;
    const res = await S.gh.publish({
      files, deletes, message, head,
      onProgress: (d, n) => { fill.style.width = `${(d / n) * 85}%`; status.textContent = `Arquivo ${d} de ${n}`; if (d === n) step(3); },
    });
    step(4); fill.style.width = "92%"; status.textContent = "";
    for (const p of uploading) S.pending.get(p).uploaded = true;
    S.savedJson = json; S.loadedText = json;
    refreshBar();

    const live = await waitLive(build, content.site.url);
    fill.style.width = "100%"; step(5);
    m.replaceChildren(h("h2", {}, live ? "Pronto, o site já está atualizado! 🎉" : "Publicado!"),
      h("p", {}, live ? "As mudanças já estão no ar." : "As alterações foram enviadas. O GitHub ainda está atualizando o site — aparece em alguns minutos (se não aparecer, atualize a página)."),
      h("p", { class: "hint" }, "Código da publicação: " + res.commit.slice(0, 7)),
      h("div", { class: "actions" }, h("a", { class: "btn", href: content.site.url, target: "_blank", rel: "noopener" }, "Abrir o site"), h("button", { class: "btn btn--primary", onclick: () => m.close() }, "Fechar")));
  } catch (e) {
    m.replaceChildren(h("h2", {}, "Não foi possível publicar"), h("p", { class: "err" }, e.message || String(e)),
      h("p", { class: "hint" }, "Suas alterações continuam aqui no painel, nada foi perdido."),
      h("div", { class: "actions" }, h("button", { class: "btn btn--primary", onclick: () => m.close() }, "Fechar")));
  } finally { S.busy = false; refreshBar(); }
}

async function waitLive(build, siteUrl) {
  if (!siteUrl) return false;
  for (let i = 0; i < 24; i++) {
    await new Promise((r) => setTimeout(r, i ? 7000 : 4000));
    try {
      const r = await fetch(`${siteUrl}?cb=${Date.now()}`, { cache: "no-store" });
      if ((await r.text()).includes(`name="build" content="${build}"`)) return true;
    } catch { /* tenta de novo */ }
  }
  return false;
}

/* ---------- partida ---------- */
(async () => {
  const saved = localStorage.getItem("af_session") || sessionStorage.getItem("af_session");
  if (!saved) return showLogin();
  try { const a = JSON.parse(saved); await start(new GitHub(a.token, a.repo)); } catch { showLogin(); }
})();

// para testes automatizados
window.__panel = { S, renderPage };
void FRAC;
