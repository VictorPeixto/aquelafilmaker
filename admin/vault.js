// Cofre: guarda o acesso ao GitHub criptografado (AES-GCM, chave derivada de usuário + senha com PBKDF2).
// Sem o usuário e a senha certos, o conteúdo do vault.json não abre.

const ITER = 600000;
const enc = new TextEncoder();
const b64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function keyFor(user, pass, salt, iter) {
  const base = await crypto.subtle.importKey("raw", enc.encode(`${user.trim().toLowerCase()}\n${pass}`), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: iter, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function seal(user, pass, payload) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFor(user, pass, salt, ITER);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify(payload))));
  return { v: 1, iter: ITER, salt: b64(salt), iv: b64(iv), data: b64(data) };
}

/** Devolve o conteúdo guardado, ou lança erro se usuário/senha não baterem. */
export async function open(user, pass, vault) {
  const key = await keyFor(user, pass, unb64(vault.salt), vault.iter);
  try {
    const raw = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(vault.iv) }, key, unb64(vault.data));
    return JSON.parse(new TextDecoder().decode(raw));
  } catch { throw new Error("Usuário ou senha incorretos."); }
}
