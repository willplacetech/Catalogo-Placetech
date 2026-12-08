/**
 * Gera o GOOGLE_REFRESH_TOKEN da SUA conta Google (não da conta de serviço).
 *
 * Por que isso é necessário: contas de serviço não têm cota de armazenamento,
 * então o Google recusa files.create() em pastas do "Meu Drive".
 * Com o refresh token da sua própria conta, os scripts criam pastas normalmente.
 *
 * Uso:
 *   1) node scripts/google-auth.js
 *   2) abra a URL que aparecer no terminal, autorize com a conta dona do Drive
 *   3) copie a linha GOOGLE_REFRESH_TOKEN=... para Back/.env
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const http = require('http');
const { google } = require('googleapis');

const PORTA = 4321;
const REDIRECT = `http://localhost:${PORTA}/oauth2callback`;
const SCOPES = ['https://www.googleapis.com/auth/drive'];

const clientId = process.env.GOOGLE_CLIENT_ID;
const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

if (!clientId || !clientSecret) {
  console.error('Faltam GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET no Back/.env.');
  console.error('Crie em: Google Cloud Console > APIs e serviços > Credenciais > ID do cliente OAuth (app para computador).');
  process.exit(1);
}

const oauth2 = new google.auth.OAuth2(clientId, clientSecret, REDIRECT);

const servidor = http.createServer(async (req, res) => {
  if (!req.url.startsWith('/oauth2callback')) {
    res.writeHead(404).end();
    return;
  }

  const code = new URL(req.url, `http://localhost:${PORTA}`).searchParams.get('code');
  if (!code) {
    res.writeHead(400).end('Codigo ausente.');
    return;
  }

  try {
    const { tokens } = await oauth2.getToken(code);
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Autorizado. Pode fechar esta aba e voltar ao terminal.');

    console.log('\n=============================================');
    if (!tokens.refresh_token) {
      console.log('Nenhum refresh_token retornado.');
      console.log('Revogue o acesso em https://myaccount.google.com/permissions e rode de novo.');
    } else {
      console.log('Cole esta linha no Back/.env:\n');
      console.log(`GOOGLE_REFRESH_TOKEN=${tokens.refresh_token}`);
    }
    console.log('=============================================\n');
  } catch (e) {
    res.writeHead(500).end('Falha ao trocar o codigo por token.');
    console.error('Erro:', e.message);
  } finally {
    servidor.close();
  }
});

servidor.listen(PORTA, () => {
  const url = oauth2.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: SCOPES
  });
  console.log('\nAbra no navegador e autorize com a conta dona do Drive:\n');
  console.log(url);
  console.log('\nAguardando o retorno em ' + REDIRECT + ' ...');
});
