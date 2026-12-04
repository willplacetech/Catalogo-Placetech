const assert = require('node:assert/strict');
const test = require('node:test');
const {
  avaliarResultadoLocal,
  inicioDoDia,
  temSucessoCompleto,
  verificarAtualizacaoDiaria
} = require('../scripts/verificar-atualizacao-diaria-ifonte');

function resultadoLocal({
  status = 'partial',
  statusMarcas = ['complete', 'complete', 'partial'],
  processed = 8,
  updated = 2,
  failureCode = 'COLLECTION_FAILED',
  falhas = [{ failureCode, mensagem: 'Timeout de coleta.' }]
} = {}) {
  return {
    mode: 'apply',
    status,
    brands: statusMarcas.map((brandStatus, index) => ({
      brand: ['Apple', 'Xiaomi', 'Garmin'][index],
      status: brandStatus
    })),
    totals: { processed, updated, drafts: 0, new: 0 },
    falhas,
    ...(failureCode ? { failureCode } : {})
  };
}

test('inicioDoDia usa meia-noite local da data informada', () => {
  const data = new Date(2026, 11, 3, 14, 30, 45);
  assert.equal(inicioDoDia(data).getTime(), new Date(2026, 11, 3).getTime());
});

test('reconhece somente execução scheduled concluída e aplicada', () => {
  assert.equal(temSucessoCompleto({
    mode: 'apply',
    status: 'completed',
    trigger: 'scheduled'
  }), true);
  assert.equal(temSucessoCompleto({
    mode: 'apply',
    status: 'partial',
    trigger: 'scheduled'
  }), false);
  assert.equal(temSucessoCompleto({
    mode: 'apply',
    status: 'completed',
    trigger: 'manual_sync'
  }), false);
});

test('aceita fallback parcial somente quando a maioria das marcas foi completa', () => {
  const avaliacao = avaliarResultadoLocal(resultadoLocal());
  assert.equal(avaliacao.sucesso, true);
  assert.equal(avaliacao.sucessoParcial, true);
  assert.equal(avaliacao.marcasCompletas, 2);
});

test('não tenta novamente após HTTP 429 mesmo sem gravações', () => {
  const avaliacao = avaliarResultadoLocal(resultadoLocal({
    statusMarcas: ['failed', 'failed', 'failed'],
    processed: 0,
    updated: 0,
    failureCode: 'RATE_LIMITED',
    falhas: [{ failureCode: 'RATE_LIMITED', mensagem: 'HTTP 429' }]
  }));
  assert.equal(avaliacao.sucesso, false);
  assert.equal(avaliacao.podeTentarNovamente, false);
});

test('interrompe o fallback diário se a origem responder HTTP 404', async () => {
  let chamadasLocais = 0;
  let esperas = 0;
  await assert.rejects(verificarAtualizacaoDiaria({
    consultarExecucao: async () => null,
    executarLocal: async () => {
      chamadasLocais++;
      return resultadoLocal({
        statusMarcas: ['failed', 'failed', 'failed'],
        processed: 0,
        updated: 0,
        failureCode: 'SOURCE_UNAVAILABLE',
        falhas: [{ failureCode: 'SOURCE_UNAVAILABLE', mensagem: 'HTTP 404' }]
      });
    },
    aguardar: async () => { esperas++; }
  }), /interrompido por SOURCE_UNAVAILABLE/);
  assert.equal(chamadasLocais, 1);
  assert.equal(esperas, 0);
});

test('usa o sucesso remoto do dia sem iniciar coleta local', async () => {
  let chamadasLocais = 0;
  const execucao = { mode: 'apply', status: 'completed', trigger: 'scheduled' };
  const resultado = await verificarAtualizacaoDiaria({
    consultarExecucao: async () => execucao,
    executarLocal: async () => { chamadasLocais++; },
    limiteEsperaCloudMs: 0
  });
  assert.equal(resultado.status, 'cloud_completed');
  assert.equal(chamadasLocais, 0);
});

test('inicia fallback imediatamente na primeira checagem sem sucesso remoto', async () => {
  let chamadasLocais = 0;
  let esperas = 0;
  const resultado = await verificarAtualizacaoDiaria({
    consultarExecucao: async () => null,
    executarLocal: async () => {
      chamadasLocais++;
      return resultadoLocal({
        status: 'completed',
        statusMarcas: ['complete', 'complete', 'complete'],
        failureCode: null,
        falhas: []
      });
    },
    aguardar: async () => { esperas++; },
    maxTentativasLocais: 1
  });
  assert.equal(resultado.status, 'local_completed');
  assert.equal(chamadasLocais, 1);
  assert.equal(esperas, 0);
});

test('tenta novamente falha transitória sem escritas e aceita maioria local', async () => {
  let chamadasLocais = 0;
  const esperas = [];
  const resultado = await verificarAtualizacaoDiaria({
    consultarExecucao: async () => null,
    executarLocal: async () => {
      chamadasLocais++;
      return chamadasLocais === 1
        ? resultadoLocal({
          statusMarcas: ['failed', 'failed', 'failed'],
          processed: 0,
          updated: 0
        })
        : resultadoLocal();
    },
    aguardar: async ms => { esperas.push(ms); },
    limiteEsperaCloudMs: 0,
    intervaloRetryMs: 1234
  });
  assert.equal(resultado.status, 'local_partial');
  assert.equal(resultado.tentativa, 2);
  assert.equal(chamadasLocais, 2);
  assert.deepEqual(esperas, [1234]);
});

test('após três falhas locais, tenta de hora em hora até concluir', async () => {
  let chamadasLocais = 0;
  const esperas = [];
  const falhaTransitoria = () => resultadoLocal({
    statusMarcas: ['failed', 'failed', 'failed'],
    processed: 0,
    updated: 0
  });
  const execucaoConcluida = resultadoLocal({
    status: 'completed',
    statusMarcas: ['complete', 'complete', 'complete'],
    failureCode: null,
    falhas: []
  });

  const resultado = await verificarAtualizacaoDiaria({
    consultarExecucao: async () => null,
    executarLocal: async () => {
      chamadasLocais++;
      return chamadasLocais <= 4 ? falhaTransitoria() : execucaoConcluida;
    },
    aguardar: async ms => { esperas.push(ms); }
  });

  assert.equal(resultado.status, 'local_completed');
  assert.equal(resultado.tentativa, 5);
  assert.equal(chamadasLocais, 5);
  assert.deepEqual(esperas, [
    10 * 60 * 1000,
    10 * 60 * 1000,
    60 * 60 * 1000,
    60 * 60 * 1000
  ]);
});

test('interrompe tentativas recorrentes se a iFonte retornar bloqueio', async () => {
  let chamadasLocais = 0;
  let esperas = 0;
  await assert.rejects(verificarAtualizacaoDiaria({
    consultarExecucao: async () => null,
    executarLocal: async () => {
      chamadasLocais++;
      return resultadoLocal({
        statusMarcas: ['failed', 'failed', 'failed'],
        processed: 0,
        updated: 0,
        failureCode: 'TARGET_BLOCKED',
        falhas: [{ failureCode: 'TARGET_BLOCKED', mensagem: 'Acesso bloqueado.' }]
      });
    },
    aguardar: async () => { esperas++; }
  }), /interrompido por TARGET_BLOCKED/);
  assert.equal(chamadasLocais, 1);
  assert.equal(esperas, 0);
});

test('interrompe a automação se a maioria não foi atingida após gravações', async () => {
  let chamadasLocais = 0;
  await assert.rejects(verificarAtualizacaoDiaria({
    consultarExecucao: async () => null,
    executarLocal: async () => {
      chamadasLocais++;
      return resultadoLocal({
        statusMarcas: ['complete', 'failed', 'failed'],
        processed: 1,
        updated: 1
      });
    },
    limiteEsperaCloudMs: 0
  }), /sem sucesso verificável/);
  assert.equal(chamadasLocais, 1);
});
