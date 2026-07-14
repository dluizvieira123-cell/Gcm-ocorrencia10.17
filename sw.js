const CACHE_NAME = 'gcm-matao-v25';
const ASSETS = ['./', './index.html', './app.js', './manifest.json', './icon-192.png', './icon-512.png', './brasao.png'];

/* Se a rede não responder dentro desse tempo, usa a cópia salva no aparelho
   em vez de continuar esperando. Isso evita o app travar pra abrir quando o
   sinal está fraco (comum em campo) — antes, sem prazo nenhum, uma rede
   lenta podia deixar a tela esperando por vários segundos antes de sequer
   tentar o cache. */
const NETWORK_TIMEOUT_MS = 3000;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

/* Estratégia para o "casco" do app (index.html, app.js, ícones etc.):
   CACHE PRIMEIRO — se já existe uma cópia salva no aparelho, ela responde
   na hora (abertura instantânea, mesmo com sinal fraco ou intermitente,
   comum em campo). Ao mesmo tempo, o app busca a versão mais nova na
   internet por trás (sem travar a abertura) e atualiza o cache — assim,
   da próxima vez que o app for aberto, já vem com a versão mais recente.
   Isso resolve o problema de toda abertura ficar esperando a rede: agora
   só a PRIMEIRA abertura (quando ainda não existe nada em cache) depende
   da rede; todas as próximas abrem imediatamente do aparelho. */
function staleWhileRevalidate(request) {
  return caches.open(CACHE_NAME).then((cache) =>
    cache.match(request).then((cached) => {
      const networkFetch = fetch(request).then((response) => {
        cache.put(request, response.clone());
        return response;
      }).catch(() => null);

      if (cached) {
        // Responde já com o que está salvo; a rede continua em segundo
        // plano só para deixar o cache atualizado pra próxima vez.
        networkFetch.catch(() => {});
        return cached;
      }
      // Nada em cache ainda (primeira abertura) — precisa mesmo da rede,
      // mas com prazo, pra não travar a tela indefinidamente.
      return Promise.race([
        networkFetch,
        new Promise((_, reject) => setTimeout(() => reject(new Error('tempo de rede esgotado')), NETWORK_TIMEOUT_MS))
      ]).then((response) => response || caches.match('./index.html'));
    })
  );
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  /* IMPORTANTE: só cuidamos aqui dos arquivos do próprio app (mesma origem —
     este mesmo site no GitHub Pages). Qualquer requisição para outro
     endereço (Firebase, Google APIs, reCAPTCHA, fontes) precisa ir direto
     pela rede, sem cache nem prazo — são conexões vivas (sincronização em
     tempo real, autenticação, verificação de dispositivo) que não podem ser
     cortadas ou respondidas com um arquivo salvo. Interceptar esse tipo de
     tráfego já causou a conexão com o Firebase ficar presa/quebrada sem
     conseguir se recuperar sozinha. */
  if(url.origin !== self.location.origin){
    return; // deixa o navegador cuidar normalmente, sem passar pelo Service Worker
  }
  if(event.request.method !== 'GET'){
    return; // idem para métodos que não são simples leitura de arquivo
  }

  event.respondWith(
    staleWhileRevalidate(event.request).catch(() => caches.match('./index.html'))
  );
});
