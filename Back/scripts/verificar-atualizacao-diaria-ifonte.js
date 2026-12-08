require('dotenv').config();
const mongoose = require('mongoose');
const IfonteSyncExecution = require('../models/IfonteSyncExecution');
const { MARCAS } = require('../services/ifonteSync');
const { main: executarSincronizacaoLocal } = require('./sincronizar-ifonte');

const INTERVALO_VERIFICACAO_MS = 5 * 60 * 1000;
const INTERVALO_RETRY_MS = 10 * 60 * 1000;
const INTERVALO_RETRY_HORARIO_MS = 60 * 60 * 1000;
const MAX_TENTATIVAS_LOCAIS = 3;
const FALHAS_SEM_RETRY = new Set(['RATE_LIMITED', 'TARGET_BLOCKED', 'SOURCE_UNAVAILABLE']);

function mensagemSegura(erro) {
  return String(erro?.message || erro)
    .replace(/mongodb(?:\+srv)?:\/\/[^\s"'<>]+/gi, '[URI MongoDB removida]');
}

function inicioDoDia(data = new Date()) {
  return new Date(data.getFullYear(), data.getMonth(), data.getDate());
}

function temSucessoCompleto(execucao) {
  return Boolean(execucao &&
    execucao.mode === 'apply' &&
    execucao.status === 'completed' &&
    execucao.trigger === 'scheduled');
}

function avaliarResultadoLocal(execucao) {
  const marcas = Array.isArray(execucao?.brands) ? execucao.brands : [];
  const marcasCompletas = marcas.filter(marca => marca.status === 'complete').length;
  const totalProcessado = Number(execucao?.totals?.processed) || 0;
  const totalEscritas = (Number(execucao?.totals?.updated) || 0) +
    (Number(execucao?.totals?.drafts) || 0) +
    (Number(execucao?.totals?.new) || 0);
  const falhas = Array.isArray(execucao?.falhas) ? execucao.falhas : [];
  const codigoFalha = execucao?.failureCode ||
    falhas.find(falha => falha?.failureCode)?.failureCode ||
    (falhas.some(falha => /HTTP\s*429|rate.?limit/i.test(falha?.mensagem || ''))
      ? 'RATE_LIMITED'
      : undefined);
  const maioriaCompleta = marcas.length === MARCAS.length &&
    marcasCompletas > marcas.length / 2;
  const sucessoCompleto = marcas.length === MARCAS.length &&
    marcas.every(marca => marca.status === 'complete') && falhas.length === 0;

  return {
    sucesso: sucessoCompleto || (maioriaCompleta && totalProcessado > 0),
    sucessoParcial: !sucessoCompleto && maioriaCompleta && totalProcessado > 0,
    podeTentarNovamente: !totalEscritas &&
      codigoFalha === 'COLLECTION_FAILED' &&
      !FALHAS_SEM_RETRY.has(codigoFalha),
    codigoFalha: codigoFalha || null,
    totalProcessado,
    totalEscritas,
    marcasCompletas,
    totalMarcas: marcas.length,
    falhas
  };
}

async function consultarSucessoDoDia({ agora = new Date(), modelo = IfonteSyncExecution } = {}) {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI não está configurada.');

  await mongoose.connect(process.env.MONGODB_URI, { dbName: 'catalogo' });
  try {
    const execucao = await modelo.findOne({
      mode: 'apply',
      status: 'completed',
      trigger: 'scheduled',
      startedAt: { $gte: inicioDoDia(agora) }
    }).sort({ startedAt: -1 }).lean();
    return temSucessoCompleto(execucao) ? execucao : null;
  } finally {
    if (mongoose.connection.readyState) await mongoose.connection.close();
  }
}

async function verificarAtualizacaoDiaria({
  agora = new Date(),
  consultarExecucao = consultarSucessoDoDia,
  executarLocal = executarSincronizacaoLocal,
  aguardar = ms => new Promise(resolve => setTimeout(resolve, ms)),
  intervaloVerificacaoMs = INTERVALO_VERIFICACAO_MS,
  intervaloRetryMs = INTERVALO_RETRY_MS,
  maxTentativasLocais = MAX_TENTATIVAS_LOCAIS,
  limiteEsperaCloudMs = 0
} = {}) {
  if (!Number.isInteger(maxTentativasLocais) || maxTentativasLocais < 1) {
    throw new Error('O limite de tentativas locais deve ser um inteiro positivo.');
  }
  if (!Number.isFinite(limiteEsperaCloudMs) || limiteEsperaCloudMs < 0) {
    throw new Error('O limite de espera cloud deve ser um número não negativo.');
  }

  let esperaRealizadaMs = 0;
  let ultimaFalhaConsulta;
  while (true) {
    try {
      const execucao = await consultarExecucao({ agora });
      if (execucao) {
        return { status: 'cloud_completed', execucao };
      }
      ultimaFalhaConsulta = null;
    } catch (erro) {
      ultimaFalhaConsulta = erro;
      console.error(`Não foi possível consultar o histórico iFonte: ${mensagemSegura(erro)}`);
      break;
    }

    if (esperaRealizadaMs >= limiteEsperaCloudMs) break;
    const restante = limiteEsperaCloudMs - esperaRealizadaMs;
    if (restante > 0) {
      const intervalo = Math.min(intervaloVerificacaoMs, restante);
      await aguardar(intervalo);
      esperaRealizadaMs += intervalo;
    }
  }

  if (ultimaFalhaConsulta) {
    console.warn('O histórico remoto não foi confirmado; tentando a sincronização local.');
  } else {
    console.warn('Nenhuma sincronização diária concluída no Render dentro da janela de espera.');
  }

  for (let tentativa = 1; ; tentativa++) {
    console.log(
      tentativa <= maxTentativasLocais
        ? `Iniciando fallback local iFonte (${tentativa}/${maxTentativasLocais}).`
        : `Iniciando fallback local iFonte (${tentativa}; repetição horária).`
    );
    let execucao;
    try {
      execucao = await executarLocal(['--apply', '--allow-partial']);
    } catch (erro) {
      console.error(`Fallback local falhou: ${mensagemSegura(erro)}`);
      throw new Error('Falha ao iniciar a sincronização local; verifique MongoDB, navegador e log.', {
        cause: erro
      });
    }

    const avaliacao = avaliarResultadoLocal(execucao);
    if (avaliacao.sucesso) {
      return {
        status: avaliacao.sucessoParcial ? 'local_partial' : 'local_completed',
        tentativa,
        execucao,
        avaliacao
      };
    }

    if (FALHAS_SEM_RETRY.has(avaliacao.codigoFalha)) {
      throw new Error(
        `Fallback local interrompido por ${avaliacao.codigoFalha}; não haverá nova coleta automática.`
      );
    }

    if (!avaliacao.podeTentarNovamente) {
      throw new Error(
        `Fallback local sem sucesso verificável após ${tentativa} tentativa(s); ` +
        `marcas completas ${avaliacao.marcasCompletas}/${avaliacao.totalMarcas}, ` +
        `produtos processados ${avaliacao.totalProcessado}, escritas ${avaliacao.totalEscritas}.`
      );
    }

    const intervaloProximaTentativa = tentativa < maxTentativasLocais
      ? intervaloRetryMs
      : INTERVALO_RETRY_HORARIO_MS;
    console.warn(
      tentativa < maxTentativasLocais
        ? `Falha transitória de coleta sem gravações; nova tentativa em ` +
          `${Math.round(intervaloProximaTentativa / 60000)} minuto(s).`
        : `As ${maxTentativasLocais} tentativas iniciais falharam sem gravações; ` +
          `continuarei de hora em hora até uma coleta válida.`
    );
    await aguardar(intervaloProximaTentativa);
  }

}

async function main() {
  throw new Error('Verificação diária iFonte desativada porque o site de origem foi removido.');
  if (!process.env.IFONTE_POLITE_DELAY_MS?.trim() ||
      !Number.isFinite(Number(process.env.IFONTE_POLITE_DELAY_MS))) {
    process.env.IFONTE_POLITE_DELAY_MS = '1800';
  }
  const resultado = await verificarAtualizacaoDiaria();
  console.log(JSON.stringify({
    status: resultado.status,
    executionId: resultado.execucao?._id || null,
    tentativa: resultado.tentativa || null,
    processed: resultado.avaliacao?.totalProcessado ?? null,
    updated: resultado.execucao?.totals?.updated ?? null,
    drafts: resultado.execucao?.totals?.drafts ?? null,
    falhas: resultado.avaliacao?.falhas?.length ?? 0
  }));
}

if (require.main === module) {
  main().catch(erro => {
    console.error(`Falha na verificação diária iFonte: ${mensagemSegura(erro)}`);
    process.exitCode = 1;
  });
}

module.exports = {
  avaliarResultadoLocal,
  inicioDoDia,
  INTERVALO_RETRY_HORARIO_MS,
  temSucessoCompleto,
  verificarAtualizacaoDiaria,
  consultarSucessoDoDia
};
