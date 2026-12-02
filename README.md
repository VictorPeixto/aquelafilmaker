# Aquela Filmmaker — Portfólio

Página estática do portfólio de [@aquelafilmaker](https://www.instagram.com/aquelafilmaker/): vídeos esportivos, fotografia e conteúdo pronto para o Instagram. Atuação em SC e PR.

Site: https://victorpeixto.github.io/aquelafilmaker/

## Estrutura

- `index.html` — página (CSS crítico embutido e minificado).
- `css/styles.css` e `js/main.js` — código-fonte legível; `js/main.min.js` é a versão minificada usada pela página.
- `assets/photos/` — fotos em WebP (320, 480, 800 e 1200 px de largura, usadas via `srcset`).
- `assets/img/` — hero, imagem de contato, ícone e imagem de compartilhamento.
- `assets/fonts/` — Anonymous Pro e Bebas Neue (licença OFL, Google Fonts).
- `assets/ui/` — ícones do visualizador de fotos.
- `content/site.json` — todo o conteúdo editável (textos, ordem dos blocos, fotos, vídeos, cores). O painel edita este arquivo.
- `admin/` — painel de edição (`/admin/`): monta o `index.html` no navegador e publica no GitHub. `admin/vault.json` guarda o acesso, criptografado com usuário e senha.
- `tools/build.mjs` — `node tools/build.mjs` regenera o `index.html` a partir de `content/site.json` (mesmo resultado do painel).
- `_headers` — cabeçalhos de cache para Netlify e Cloudflare Pages.

## Painel de edição

Endereço: https://victorpeixto.github.io/aquelafilmaker/admin/ — entra com usuário e senha, edita fotos, vídeos, textos, ordem, data e cores, e clica em **Publicar alterações**. O site atualiza sozinho em cerca de 1 minuto.

Configuração única (uma vez só): abrir `/admin/configurar.html`, escolher usuário e senha (mínimo 10 caracteres) e colar um token fine-grained do GitHub (https://github.com/settings/personal-access-tokens/new) restrito a este repositório, com permissão *Contents: Read and write*. O token fica criptografado em `admin/vault.json`; quando expirar, repita a configuração.

Depois de publicar pelo painel, rode `git pull` antes de mexer no código localmente.

## Créditos e direitos

As fotos e vídeos são de @aquelafilmaker e **não** podem ser copiados ou reutilizados sem autorização dela. O layout segue o modelo de portfólio do Adobe Express.
