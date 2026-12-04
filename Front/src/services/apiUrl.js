const LOCAL_API_URL = 'http://localhost:5000';
const PRODUCTION_API_URL = 'https://back-ka2g.onrender.com';

export function createApiBaseUrl({ hostname, isNativePlatform, configuredApiUrl }) {
  const isLocalBrowser = !isNativePlatform && ['localhost', '127.0.0.1'].includes(hostname);
  const apiUrl = configuredApiUrl || (isLocalBrowser ? LOCAL_API_URL : PRODUCTION_API_URL);

  return `${apiUrl.replace(/\/+$/, '')}/api`;
}
