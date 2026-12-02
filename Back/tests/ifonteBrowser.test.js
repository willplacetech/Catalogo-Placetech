const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const net = require('node:net');
const { PassThrough } = require('node:stream');
const test = require('node:test');
const { criarChromiumIfonte } = require('../services/ifonteBrowser');

async function criarServidorPorta() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return server;
}

test('mantém Playwright como mecanismo padrão', () => {
  const chromium = { launch() {} };
  assert.equal(criarChromiumIfonte({ chromium }), chromium);
});

test('rejeita mecanismo de navegador não suportado', () => {
  assert.throws(
    () => criarChromiumIfonte({ engine: 'desconhecido' }),
    /IFONTE_BROWSER_ENGINE inválido/
  );
});

test('reporta binário Obscura ausente sem fallback silencioso', async () => {
  const child = new EventEmitter();
  child.exitCode = null;
  child.signalCode = null;
  child.stderr = new PassThrough();
  const obscura = criarChromiumIfonte({
    engine: 'obscura',
    chromium: { connectOverCDP: async () => assert.fail('não deve conectar') },
    reservePort: async () => 9222,
    spawnProcess: () => {
      process.nextTick(() => child.emit('error', Object.assign(new Error('spawn ENOENT'), {
        code: 'ENOENT'
      })));
      return child;
    }
  });

  await assert.rejects(obscura.launch(), /Não foi possível iniciar o Obscura/);
});

test('inicia Obscura sem stealth, respeita robots e encerra o processo ao fechar', async t => {
  const server = await criarServidorPorta();
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = server.address().port;
  const child = new EventEmitter();
  child.pid = 1234;
  child.exitCode = null;
  child.signalCode = null;
  child.stderr = new PassThrough();
  child.kill = () => {
    child.killed = true;
    child.exitCode = 0;
    child.emit('exit', 0, null);
    return true;
  };
  let spawnArgs;
  let endpoint;
  let closed = false;
  const context = {};
  const browser = {
    newContext: async () => context,
    close: async () => { closed = true; }
  };
  const chromium = {
    connectOverCDP: async url => {
      endpoint = url;
      return browser;
    }
  };
  const obscura = criarChromiumIfonte({
    engine: 'obscura',
    binaryPath: 'obscura-test',
    chromium,
    reservePort: async () => port,
    spawnProcess: (binary, args, options) => {
      spawnArgs = { binary, args, options };
      return child;
    }
  });

  const connectedBrowser = await obscura.launch({ headless: true });
  assert.equal(spawnArgs.binary, 'obscura-test');
  assert.deepEqual(spawnArgs.args, ['serve', '--port', String(port), '--obey-robots']);
  assert.equal(spawnArgs.options.windowsHide, true);
  assert.equal(endpoint, `ws://127.0.0.1:${port}`);
  assert.equal(await connectedBrowser.newContext(), context);

  await connectedBrowser.close();
  assert.equal(closed, true);
  assert.equal(child.killed, true);
});
