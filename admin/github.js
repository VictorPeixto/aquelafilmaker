// Cliente mínimo da API do GitHub: lê o conteúdo e publica tudo em UM commit (fotos, vídeos, JSON e index.html juntos).
// Usa só fetch; funciona no navegador e no Node 18+.

const API = "https://api.github.com";

export class GitError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

function toBase64Utf8(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export class GitHub {
  constructor(token, repo, branch = "main") {
    this.token = token;
    this.repo = repo;            // "dono/repositorio"
    this.branch = branch;
  }

  async req(path, { method = "GET", body, accept = "application/vnd.github+json" } = {}) {
    let r;
    try {
      r = await fetch(API + path, {
        method,
        headers: {
          Authorization: `Bearer ${this.token}`,
          Accept: accept,
          "X-GitHub-Api-Version": "2022-11-28",
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        cache: "no-store",
      });
    } catch {
      throw new GitError("Sem conexão com o GitHub. Confira a internet e tente de novo.", 0);
    }
    if (r.ok) return accept.includes("raw") ? r.text() : r.status === 204 ? null : r.json();
    let detail = "";
    try { detail = (await r.json()).message || ""; } catch { /* sem corpo */ }
    if (r.status === 401) throw new GitError("O acesso do painel ao site venceu ou foi desligado. Abra “configurar.html” para renovar.", 401);
    if (r.status === 403 && /rate limit/i.test(detail)) throw new GitError("O GitHub pediu uma pausa (limite de requisições). Espere alguns minutos.", 403);
    if (r.status === 404) throw new GitError("O token não enxerga este repositório. Crie o token de novo no GitHub: em “Repository access” escolha “Only select repositories” e marque aquelafilmaker, e confira se o nome do repositório está certo (usuario/repositorio).", 404);
    if (r.status === 403) throw new GitError("O token enxerga o repositório mas não pode alterar. Crie o token de novo com a permissão “Contents: Read and write” (em Repository permissions).", 403);
    if (r.status === 409 || r.status === 422) throw new GitError("O site mudou enquanto você editava (alguém publicou antes). Recarregue o painel e refaça a alteração.", r.status);
    throw new GitError(`Erro do GitHub (${r.status}). ${detail}`, r.status);
  }

  /** Confere token + repositório; devolve se dá para publicar. */
  async check() {
    const info = await this.req(`/repos/${this.repo}`);
    if (!info.permissions || !info.permissions.push) throw new GitError("Este acesso só consegue ler o site, não alterar. Refaça o token com a permissão “Contents: Read and write”.", 403);
    return info;
  }

  async getText(path) {
    return this.req(`/repos/${this.repo}/contents/${path}?ref=${encodeURIComponent(this.branch)}`, { accept: "application/vnd.github.raw+json" });
  }

  async head() {
    const ref = await this.req(`/repos/${this.repo}/git/ref/heads/${this.branch}`);
    const commit = await this.req(`/repos/${this.repo}/git/commits/${ref.object.sha}`);
    return { commit: ref.object.sha, tree: commit.tree.sha };
  }

  async listFiles(treeSha) {
    const t = await this.req(`/repos/${this.repo}/git/trees/${treeSha}?recursive=1`);
    return t.tree.filter((e) => e.type === "blob").map((e) => e.path);
  }

  /**
   * files:   Map caminho -> {text} | {base64}
   * deletes: caminhos a remover
   * Cria os blobs, a árvore, o commit e move o branch — tudo ou nada.
   */
  async publish({ files, deletes = [], message, onProgress = () => {}, head }) {
    const base = head || (await this.head());
    const entries = [...files.entries()];
    const tree = [];
    let done = 0;
    const queue = entries.slice();
    const worker = async () => {
      for (let e = queue.shift(); e; e = queue.shift()) {
        const [path, data] = e;
        const body = data.base64 ? { content: data.base64, encoding: "base64" } : { content: toBase64Utf8(data.text), encoding: "base64" };
        let sha;
        for (let attempt = 0; ; attempt++) {
          try { sha = (await this.req(`/repos/${this.repo}/git/blobs`, { method: "POST", body })).sha; break; }
          catch (err) { if (attempt >= 2 || (err.status && err.status < 500 && err.status !== 0)) throw err; }
        }
        tree.push({ path, mode: "100644", type: "blob", sha });
        onProgress(++done, entries.length);
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, entries.length) }, worker));
    for (const path of deletes) tree.push({ path, mode: "100644", type: "blob", sha: null });
    const newTree = await this.req(`/repos/${this.repo}/git/trees`, { method: "POST", body: { base_tree: base.tree, tree } });
    const commit = await this.req(`/repos/${this.repo}/git/commits`, { method: "POST", body: { message, tree: newTree.sha, parents: [base.commit] } });
    await this.req(`/repos/${this.repo}/git/refs/heads/${this.branch}`, { method: "PATCH", body: { sha: commit.sha, force: false } });
    return { commit: commit.sha };
  }
}
