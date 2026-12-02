// Configuração única: guarda o token do GitHub criptografado (usuário + senha) em admin/vault.json.
import { GitHub } from "./github.js";
import { seal } from "./vault.js";

const $ = (id) => document.getElementById(id);
const m = /^([\w-]+)\.github\.io$/.exec(location.hostname), p = location.pathname.split("/")[1];
$("repo").value = m && p ? `${m[1]}/${p}` : "VictorPeixto/aquelafilmaker";

$("f").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("err").textContent = ""; $("ok").textContent = "";
  const user = $("user").value.trim(), pass = $("pass").value, token = $("token").value.trim(), repo = $("repo").value.trim();
  if (pass !== $("pass2").value) { $("err").textContent = "As senhas não são iguais."; return; }
  if (pass.length < 10) { $("err").textContent = "Use uma senha com pelo menos 10 caracteres."; return; }
  const btn = $("go"); btn.disabled = true; btn.textContent = "Salvando…";
  try {
    const gh = new GitHub(token, repo);
    await gh.check();
    const vault = await seal(user, pass, { token, repo });
    await gh.publish({ files: new Map([["admin/vault.json", { text: JSON.stringify(vault) + "\n" }]]), message: "Painel: configura o acesso" });
    $("ok").textContent = "Pronto! Em cerca de 1 minuto o painel já aceita esse usuário e essa senha. Pode fechar esta página.";
    $("token").value = ""; $("pass").value = ""; $("pass2").value = "";
  } catch (err) { $("err").textContent = err.message; }
  btn.disabled = false; btn.textContent = "Salvar acesso";
});
