/**
 * Service Worker para Cache de Recursos Estáticos (PWA).
 * Estratégia utilizada: Network First com Fallback para Cache.
 * (Tenta buscar da rede; se falhar ou estiver offline, usa a versão guardada).
 */
'use strict';

// IMPORTANTE: Altere o número da versão sempre que atualizar arquivos no servidor.
const CACHE = 'listmercadao-v5-arquivos-1'; 
const ASSETS = [
  './', './index.html', './manifest.json', './assets/css/style.css',
  './assets/js/app.js', './assets/js/tarefas-plus.js', './assets/js/compartilhamento-alertas.js',
  './assets/icons/icon-192.png', './assets/icons/icon-512.png'
];

// Evento de Instalação: Baixa e guarda os arquivos no cache
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)));
  self.skipWaiting(); // Força o novo service worker a assumir imediatamente
});

// Evento de Ativação: Limpa caches antigos de versões anteriores
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))
    ))
  );
  self.clients.claim();
});

// Evento Fetch: Intercepta requisições
self.addEventListener('fetch', (event) => {
  // Ignora requisições que não sejam GET
  if (event.request.method !== 'GET') return;
  
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        // Se a resposta da rede for válida, guarda uma cópia no cache atualizado
        if (response.ok && new URL(event.request.url).origin === self.location.origin) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put(event.request, copy)));
        }
        return response;
      })
      .catch(() => 
        // Se falhar (offline), busca no cache. Se for uma navegação de página, devolve o index.html.
        caches.match(event.request).then(
          (cached) => cached || (event.request.mode === 'navigate' ? caches.match('./index.html') : Response.error())
        )
      )
  );
});