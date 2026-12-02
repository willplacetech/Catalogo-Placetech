const { spawn } = require('node:child_process');
const net = require('node:net');
const { chromium: playwrightChromium } = require('playwright');

const STARTUP_TIMEOUT_MS = 10000;
const SHUTDOWN_TIMEOUT_MS = 2000;
const RETRY_INTERVAL_MS = 100;

function buscarPortaLivre() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
}

function aguardar(intervalo) {
  return new Promise(resolve => setTimeout(resolve, intervalo));
}

function formatarErroInicial(mensagem, stderr, causa) {
  const detalhe = stderr.trim();
  const erro = new Error(detalhe ? `${mensagem} ${detalhe}` : mensagem);
  if (causa) erro.cause = causa;
  return erro;
}

async function aguardarServidor({ child, port, getStderr, getSpawnError }) {
  const prazo = Date.now() + STARTUP_TIMEOUT_MS;

  while (Date.now() < prazo) {
    const spawnError = getSpawnError();
    if (spawnError) {
      throw formatarErroInicial('Não foi possível iniciar o Obscura.', getStderr(), spawnError);
    }
    if (child.exitCode !== null || child.signalCode !== null) {
      throw formatarErroInicial(
        `O Obscura encerrou antes de abrir a porta ${port}.`,
        getStderr()
      );
    }

    try {
      await new Promise((resolve, reject) => {
        const socket = net.createConnection({ host: '127.0.0.1', port });
        socket.once('connect', () => {
          socket.destroy();
          resolve();
        });
        socket.once('error', error => {
          socket.destroy();
          reject(error);
        });
      });
      return;
    } catch (error) {
      if (!['ECONNREFUSED', 'ECONNRESET'].includes(error.code)) throw error;
      await aguardar(RETRY_INTERVAL_MS);
    }
  }

  throw formatarErroInicial(
    `Tempo esgotado aguardando o Obscura na porta ${port}.`,
    getStderr()
  );
}

function encerrarProcesso(child, getStderr) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      child.removeListener('exit', aoEncerrar);
      reject(formatarErroInicial('O processo Obscura não encerrou no prazo.', getStderr()));
    }, SHUTDOWN_TIMEOUT_MS);
    const aoEncerrar = () => {
      clearTimeout(timeout);
      resolve();
    };

    child.once('exit', aoEncerrar);
    if (!child.kill()) {
      clearTimeout(timeout);
      child.removeListener('exit', aoEncerrar);
      reject(formatarErroInicial('Não foi possível encerrar o processo Obscura.', getStderr()));
    }
  });
}

async function encerrarSeIniciado(child, getStderr) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  await encerrarProcesso(child, getStderr);
}

function criarChromiumObscura({
  binaryPath = process.env.OBSCURA_BIN || 'obscura',
  chromium = playwrightChromium,
  spawnProcess = spawn,
  reservePort = buscarPortaLivre
} = {}) {
  return {
    async launch() {
      const port = await reservePort();
      const child = spawnProcess(binaryPath, [
        'serve',
        '--port',
        String(port),
        '--obey-robots'
      ], {
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: true
      });
      let stderr = '';
      let spawnError = null;
      child.stderr?.on('data', chunk => {
        stderr = `${stderr}${chunk}`.slice(-2000);
      });
      child.once('error', error => {
        spawnError = error;
      });

      try {
        await aguardarServidor({
          child,
          port,
          getStderr: () => stderr,
          getSpawnError: () => spawnError
        });
        const browser = await chromium.connectOverCDP(`ws://127.0.0.1:${port}`);
        return {
          newContext: (...args) => browser.newContext(...args),
          async close() {
            try {
              await browser.close();
            } finally {
              await encerrarProcesso(child, () => stderr);
            }
          }
        };
      } catch (error) {
        try {
          await encerrarSeIniciado(child, () => stderr);
        } catch (erroEncerramento) {
          throw new AggregateError(
            [error, erroEncerramento],
            'A conexão com o Obscura falhou e o processo não pôde ser encerrado.'
          );
        }
        throw error;
      }
    }
  };
}

function criarChromiumIfonte({
  engine = process.env.IFONTE_BROWSER_ENGINE || 'playwright',
  ...opcoesObscura
} = {}) {
  if (engine === 'playwright') return opcoesObscura.chromium || playwrightChromium;
  if (engine === 'obscura') return criarChromiumObscura(opcoesObscura);
  throw new Error(`IFONTE_BROWSER_ENGINE inválido: "${engine}". Use "playwright" ou "obscura".`);
}

module.exports = {
  criarChromiumIfonte,
  criarChromiumObscura
};
