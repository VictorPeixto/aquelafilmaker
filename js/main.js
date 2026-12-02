// Aquela Filmmaker — comportamento da página:
// splash de carregamento, animação do hero, lightbox da galeria e botão "voltar ao topo".

const root = document.documentElement;

/* Ao atualizar (F5, puxar para recarregar, voltar pelo histórico) a página sempre começa no topo:
   sem restaurar a rolagem anterior e sem pular para a âncora da URL. */
if ("scrollRestoration" in history) history.scrollRestoration = "manual";
if (location.hash) history.replaceState(null, "", location.pathname + location.search);
window.scrollTo(0, 0);
window.addEventListener("pageshow", (event) => { if (event.persisted) window.scrollTo(0, 0); });
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

/* --- Splash ---------------------------------------------------------------
   Como no original: a barra avança conforme as imagens da primeira tela carregam
   (largura = carregadas / total, com transição de 0,6 s) e, 1 s depois da última,
   a tela de carregamento some de uma vez. */
(function splash() {
  const splashEl = document.querySelector(".splash");
  if (!splashEl) return;

  root.classList.add("is-loading"); // título escondido atrás do splash até ele fechar
  const bg = splashEl.querySelector(".splash__bg");
  const fill = splashEl.querySelector(".splash__fill");
  const heroImage = document.querySelector(".hero__image");

  // fundo desfocado aparece (fade de 0,2 s) assim que a foto do hero estiver pronta
  // (reaproveita o arquivo que o <img> já escolheu no srcset: sem segundo download)
  function showBackground() {
    bg.style.backgroundImage = `url("${heroImage.currentSrc || heroImage.src}")`;
    bg.classList.add("is-visible");
  }
  if (heroImage.complete && heroImage.naturalWidth) showBackground();
  else heroImage.addEventListener("load", showBackground, { once: true });

  // imagens que contam para o progresso: hero + as que aparecem nas duas primeiras telas
  const tracked = [heroImage, ...document.querySelectorAll("main img")].filter(
    (img) => img === heroImage || img.getBoundingClientRect().top < window.innerHeight * 2
  );
  tracked.forEach((img) => { img.loading = "eager"; }); // lazy não carregaria a tempo de fechar a barra
  let done = 0;
  let closed = false;

  function close() {
    if (closed) return;
    closed = true;
    splashEl.remove();
    root.classList.remove("is-loading");
    root.classList.add("is-revealed"); // dispara a entrada suave do hero
  }

  function count() {
    done += 1;
    fill.style.width = `${(done / tracked.length) * 100}%`;
    if (done >= tracked.length) setTimeout(close, 1000);
  }

  tracked.forEach((img) => {
    if (img.complete) count();
    else {
      img.addEventListener("load", count, { once: true });
      img.addEventListener("error", count, { once: true });
    }
  });

  setTimeout(close, 10000); // rede muito lenta: não prende o visitante
})();

/* --- Hero: zoom do fundo e deslize do título -------------------------------
   scroll 0 → altura da janela:  fundo 1 → 1,1  |  título desce até a metade da janela. */
(function heroMotion() {
  const hero = document.querySelector(".hero");
  const text = hero.querySelector(".hero__text");
  // com CSS scroll-driven (Chrome, Edge, Safari 26+) o próprio navegador anima na rolagem;
  // o JS só informa a curva do título. Sem suporte, usa o cálculo por evento de rolagem abaixo.
  const cssDriven = CSS.supports("animation-timeline", "scroll()");
  let vh = hero.offsetHeight;
  let boxTop = 0;
  let boxHeight = 0;

  function measure() {
    vh = hero.offsetHeight;        // = 100svh: estável mesmo quando a barra do navegador some
    boxTop = text.offsetTop;       // posição do bloco de texto dentro do hero (sem transform)
    boxHeight = text.offsetHeight;
    // curva: começa acompanhando a rolagem e termina com o título centralizado na metade inferior
    hero.style.setProperty("--hero-curve", `${((vh * 0.5 - boxHeight) / 2 - boxTop).toFixed(1)}px`);
  }

  function update() {
    if (cssDriven) return;
    if (reduceMotion.matches) {
      hero.style.removeProperty("--hero-zoom");
      hero.style.removeProperty("--hero-drift");
      return;
    }
    const y = Math.min(Math.max(window.scrollY, 0), vh);
    const zoom = 1 + 0.1 * (y / vh);

    const travel = vh * 0.5;
    const a = Math.min(y / travel, 1);
    const curve = (travel - boxHeight) / 2 - boxTop;
    const drift = travel * a + curve * a * a;

    hero.style.setProperty("--hero-zoom", zoom.toFixed(4));
    hero.style.setProperty("--hero-drift", `${drift.toFixed(1)}px`);
  }

  if (!cssDriven) window.addEventListener("scroll", update, { passive: true });
  window.addEventListener("resize", () => { measure(); update(); });
  reduceMotion.addEventListener("change", update);
  measure();
  update();
})();

/* --- Fotos protegidas: sem menu de salvar ao segurar/clicar com o direito e sem arrastar ------ */
(function protectPhotos() {
  const isPhoto = (target) => target instanceof Element && target.closest("img, .tile, .lightbox");
  document.addEventListener("contextmenu", (event) => { if (isPhoto(event.target)) event.preventDefault(); });
  document.addEventListener("dragstart", (event) => { if (isPhoto(event.target)) event.preventDefault(); });
})();

/* --- Lightbox -------------------------------------------------------------- */
(function lightboxGallery() {
  const tiles = [...document.querySelectorAll(".tile")];
  const lightbox = document.querySelector(".lightbox");
  const lightboxImage = lightbox.querySelector(".lightbox__image");
  let current = 0;

  function show(index) {
    current = (index + tiles.length) % tiles.length;
    const img = tiles[current].querySelector("img");
    lightbox.classList.add("is-loading"); // girador até a foto carregar
    lightboxImage.src = tiles[current].href;
    lightboxImage.alt = img.alt;
    if (lightboxImage.complete) lightbox.classList.remove("is-loading");
  }

  tiles.forEach((tile, index) => {
    tile.addEventListener("click", (event) => {
      event.preventDefault();
      show(index);
      lightbox.showModal();
    });
  });

  lightboxImage.addEventListener("load", () => lightbox.classList.remove("is-loading"));
  lightboxImage.addEventListener("error", () => lightbox.classList.remove("is-loading"));

  lightbox.querySelector(".lightbox__close").addEventListener("click", () => lightbox.close());
  lightbox.querySelector(".lightbox__nav--prev").addEventListener("click", () => show(current - 1));
  lightbox.querySelector(".lightbox__nav--next").addEventListener("click", () => show(current + 1));

  // clique no fundo escuro fecha; <dialog> já trata Esc
  lightbox.addEventListener("click", (event) => {
    if (event.target === lightbox) lightbox.close();
  });

  lightbox.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft") show(current - 1);
    if (event.key === "ArrowRight") show(current + 1);
  });
})();

/* --- Voltar ao topo ---------------------------------------------------------
   Aparece depois da primeira tela e some 1 s depois que a rolagem para
   (fica visível enquanto o mouse ou o foco estiverem nele). */
(function backToTop() {
  const button = document.querySelector(".to-top");
  const IDLE_MS = 1000;
  let timer;
  let engaged = false; // mouse ou foco em cima do botão

  function hide() {
    button.classList.add("is-hidden");
  }

  function onScroll() {
    clearTimeout(timer);
    if (window.scrollY < window.innerHeight) {
      hide();
      return;
    }
    button.classList.remove("is-hidden");
    timer = setTimeout(() => { if (!engaged) hide(); }, IDLE_MS);
  }

  function engage(on) {
    engaged = on;
    clearTimeout(timer);
    if (!on && window.scrollY >= window.innerHeight) timer = setTimeout(hide, IDLE_MS);
  }

  button.addEventListener("mouseenter", () => engage(true));
  button.addEventListener("mouseleave", () => engage(false));
  button.addEventListener("focus", () => engage(true));
  button.addEventListener("blur", () => engage(false));
  button.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));
  window.addEventListener("scroll", onScroll, { passive: true });
})();
