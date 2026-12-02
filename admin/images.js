// Processamento de imagens no próprio navegador: reduz, converte para WebP e gera os tamanhos do srcset.
import { DEFAULT_WS, HERO_WS, CONTACT_WS } from "./render.js";

export { DEFAULT_WS, HERO_WS, CONTACT_WS };

export const MAX_VIDEO_MB = 60;

export const stamp = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

async function bitmapOf(file) {
  try { return await createImageBitmap(file, { imageOrientation: "from-image" }); }
  catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally { URL.revokeObjectURL(url); }
  }
}

const sizeOf = (b) => ({ w: b.width || b.naturalWidth, h: b.height || b.naturalHeight });

function canvasFor(w, h) {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c;
}

function toBlob(canvas, type, quality) {
  if (canvas.convertToBlob) return canvas.convertToBlob({ type, quality });
  return new Promise((ok) => canvas.toBlob(ok, type, quality));
}

let webpOk;
async function supportsWebp() {
  if (webpOk === undefined) {
    try {
      const c = canvasFor(2, 2);
      c.getContext("2d").fillRect(0, 0, 1, 1);   // sem desenhar nada, o canvas não gera arquivo
      const blob = await toBlob(c, "image/webp", 0.8);
      webpOk = !!blob && blob.type === "image/webp";
    } catch { webpOk = false; }
  }
  return webpOk;
}

export const blobToBase64 = (blob) => new Promise((ok, fail) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(",")[1]);
  r.onerror = () => fail(r.error);
  r.readAsDataURL(blob);
});

/**
 * Gera as versões de largura fixa de uma foto.
 * Devolve {w, h, ws, ext, variants: [{w, blob}]} — w/h são as medidas da maior versão.
 */
export async function makeVariants(file, widths, quality = 0.82) {
  const bmp = await bitmapOf(file);
  const { w: W, h: H } = sizeOf(bmp);
  if (!W || !H) throw new Error("Não consegui abrir essa imagem.");
  const webp = await supportsWebp();
  const type = webp ? "image/webp" : "image/jpeg", ext = webp ? "webp" : "jpg";
  let ws = widths.filter((x) => x <= W);
  if (!ws.length) ws = [W];
  const variants = [];
  for (const tw of ws) {
    const th = Math.round((H * tw) / W);
    const c = canvasFor(tw, th);
    const ctx = c.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bmp, 0, 0, tw, th);
    variants.push({ w: tw, h: th, blob: await toBlob(c, type, quality) });
  }
  if (bmp.close) bmp.close();
  const top = variants[variants.length - 1];
  return { w: top.w, h: top.h, ws, ext, variants };
}

/** Imagem de compartilhamento (WhatsApp, Instagram…): 1200×630 recortada ao redor do foco. */
export async function makeCover(file, focus = "50% 50%") {
  const bmp = await bitmapOf(file);
  const { w: W, h: H } = sizeOf(bmp);
  const [fx, fy] = focus.split(" ").map((v) => parseFloat(v) / 100);
  const scale = Math.max(1200 / W, 630 / H);
  const dw = W * scale, dh = H * scale;
  const c = canvasFor(1200, 630);
  const ctx = c.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, -(dw - 1200) * fx, -(dh - 630) * fy, dw, dh);
  if (bmp.close) bmp.close();
  return toBlob(c, "image/jpeg", 0.85);
}
