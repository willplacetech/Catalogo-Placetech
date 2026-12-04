import axios from 'axios';
import { Capacitor } from '@capacitor/core';
import { TOKEN_KEY } from '../context/auth';
import { createApiBaseUrl } from './apiUrl';

const api = axios.create({
  baseURL: createApiBaseUrl({
    hostname: window.location.hostname,
    isNativePlatform: Capacitor.isNativePlatform(),
    configuredApiUrl: import.meta.env.VITE_API_URL
  })
});

// 🔐 Interceptor de Requisição — Adiciona token JWT
api.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// 🔄 Interceptor de Resposta — Trata erros 401
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      console.error('❌ Erro 401 recebido:', error.response?.data?.error);

      const pathname = window.location.pathname;
      // ✅ Só força logout/redirect em sub-rotas protegidas (ex: /loja/produtos, /loja/pedidos)
      // NUNCA em /loja ou /loja/ (que é a própria página de login)
      const isProtectedSubRoute =
        pathname.startsWith('/loja/') && pathname.replace(/\/$/, '') !== '/loja';

      if (isProtectedSubRoute) {
        console.log('🔄 Sessão expirada — redirecionando para login...');
        localStorage.removeItem(TOKEN_KEY);
        window.location.assign('/loja');
      }
    }
    return Promise.reject(error);
  }
);

export default api;