const express = require('express');
const rateLimit = require('express-rate-limit');
const { requireAdmin } = require('../middleware/auth');
const { requireIfonteSyncToken } = require('../middleware/ifonteSyncAuth');
const IfonteSyncExecution = require('../models/IfonteSyncExecution');
const { validarSnapshot } = require('../services/ifonteSnapshot');
const { criarColetorPublico } = require('../services/ifontePublicCrawler');
const { validarEntradaManual, coletarEscopoManual } = require('../services/ifonteManualRecovery');

function criarRotasIfonte(modeloExecucao = IfonteSyncExecution, {
  aplicadorSnapshot = null,
  aplicadorManual = null,
  criarColetor = criarColetorPublico,
  autenticarSnapshot = requireIfonteSyncToken
} = {}) {
  const router = express.Router();
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 2,
    message: { erro: 'Muitas solicitações. Tente novamente em 15 minutos.' },
    standardHeaders: true,
    legacyHeaders: false
  });
  const failureCodes = new Set([
    'RATE_LIMITED',
    'RESULT_LIMIT',
    'AMBIGUOUS_IDENTITY',
    'INVALID_PRODUCT',
    'COVERAGE_INCOMPLETE',
    'COLLECTION_FAILED',
    'SOURCE_UNAVAILABLE'
  ]);
  const triggers = new Set(['scheduled', 'manual_preview', 'manual_sync']);
  let manualRunAtivo = false;
  let manualRunId = null;

  function validarEscopo(scope, { diagnostico = false } = {}) {
    if (!scope || typeof scope !== 'object' || Array.isArray(scope) ||
        typeof scope.query !== 'string' || scope.query.length > 200 ||
        typeof scope.category !== 'string' || scope.category.length > 120 ||
        typeof scope.condition !== 'string' || scope.condition.length > 80 ||
        !Number.isInteger(scope.observedResults) || scope.observedResults < 0 ||
        scope.observedResults > 20 || scope.resultLimit !== 20 ||
        (!diagnostico && (scope.observedResults >= 20 || !scope.query.trim() ||
          !scope.category.trim() || !scope.condition.trim()))) {
      return null;
    }
    return {
      query: scope.query.trim(),
      category: scope.category.trim(),
      condition: scope.condition.trim(),
      observedResults: scope.observedResults,
      resultLimit: 20
    };
  }

  function totaisExecucao(totals = {}) {
    const campos = [
      'publicProducts', 'processed', 'existing', 'new', 'unchanged', 'updated',
      'drafts', 'ambiguous', 'notFound', 'missing', 'already_tracked',
      'catalog_match', 'invalid', 'created'
    ];
    return Object.fromEntries(campos.map(campo => [
      campo,
      Number.isInteger(totals[campo]) && totals[campo] >= 0 ? totals[campo] : 0
    ]));
  }

  async function validarAplicadorManual(entrada) {
    if (!aplicadorManual || typeof aplicadorManual[entrada.action === 'preview' ? 'preview' : 'sync'] !== 'function') {
      throw new Error('Aplicador manual iFonte não está configurado.');
    }
  }

  async function coletarDados(entrada, coletor) {
    const { scope, products } = await coletarEscopoManual({ coletor, ...entrada });
    const method = entrada.action === 'preview' ? 'preview' : 'sync';
    const resultado = await aplicadorManual[method]({ scope, products });
    return { scope, resultado };
  }

  async function processarResultado(id, { scope, resultado, action }) {
    if (!resultado || !Array.isArray(resultado.candidates) || !resultado.totals ||
        !['completed', 'blocked', 'partial'].includes(resultado.status || 'completed')) {
      throw new Error('O aplicador manual retornou um resultado inválido.');
    }

    const status = resultado.status || 'completed';
    let failureCode;
    if (status === 'completed') {
      failureCode = undefined;
    } else if (status === 'blocked') {
      failureCode = 'INVALID_PRODUCT';
    } else {
      failureCode = 'COLLECTION_FAILED';
    }
    const mode = action === 'preview' ? 'dry_run' : 'apply';
    await modeloExecucao.findByIdAndUpdate(id, {
      $set: {
        mode,
        status,
        completedAt: new Date(),
        scope,
        totals: totaisExecucao(resultado.totals),
        candidates: resultado.candidates,
        ...(failureCode ? {
          failureCode,
          falhas: [{ failureCode, mensagem: `Execução manual finalizada com status ${status}.` }]
        } : { failureCode: undefined, falhas: [] })
      }
    });
  }

  async function processarExecucaoDireta(id, entrada) {
    let coletor;
    try {
      await validarAplicadorManual(entrada);
      coletor = await criarColetor();
      const { scope, resultado } = await coletarDados(entrada, coletor);
      await processarResultado(id, { scope, resultado, action: entrada.action });
    } catch (erro) {
      const scope = {
        query: entrada.query,
        category: entrada.category,
        condition: entrada.condition,
        observedResults: Number.isInteger(erro.scope?.observedResults)
          ? Math.max(0, Math.min(20, erro.scope.observedResults)) : 0,
        resultLimit: 20
      };
      const failureCode = failureCodes.has(erro.failureCode)
        ? erro.failureCode : 'COLLECTION_FAILED';
      const mensagem = String(erro.message || 'Falha ao coletar produtos na iFonte.').trim().slice(0, 500);
      console.error('Erro na recuperação direta iFonte:', mensagem);
      try {
        await modeloExecucao.findByIdAndUpdate(id, {
          $set: {
            mode: 'diagnostic',
            status: 'failed',
            completedAt: new Date(),
            scope,
            failureCode,
            falhas: [{ failureCode, mensagem }]
          }
        });
      } catch (erroHistorico) {
        console.error('Erro ao registrar falha da recuperação direta iFonte:', erroHistorico.message);
      }
    } finally {
      if (typeof coletor?.fechar === 'function') {
        try {
          await coletor.fechar();
        } catch (erro) {
          console.error('Erro ao encerrar navegador da recuperação direta iFonte:', erro.message);
        }
      }
      manualRunAtivo = false;
      manualRunId = null;
    }
  }

  function verificarExecucaoExistente(req, res) {
    if (manualRunAtivo) {
      res.status(409).json({
        erro: 'Já existe uma recuperação iFonte em andamento.',
        execucaoId: manualRunId
      });
      return false;
    }
    return true;
  }

  async function iniciarExecucao(res, entrada) {
    manualRunAtivo = true;
    try {
      const execucao = await modeloExecucao.create({
        mode: entrada.action === 'preview' ? 'dry_run' : 'apply',
        trigger: entrada.action === 'preview' ? 'manual_preview' : 'manual_sync',
        status: 'running',
        startedAt: new Date(),
        scope: {
          query: entrada.query,
          category: entrada.category,
          condition: entrada.condition,
          observedResults: 0,
          resultLimit: 20
        }
      });
      manualRunId = String(execucao._id);
      setImmediate(() => {
        processarExecucaoDireta(execucao._id, entrada).catch(erro => {
          console.error('Erro inesperado na recuperação direta iFonte:', erro.message);
          manualRunAtivo = false;
          manualRunId = null;
        });
      });
      return res.status(202).json({ sucesso: true, execucao });
    } catch (erro) {
      manualRunAtivo = false;
      manualRunId = null;
      console.error('Erro ao iniciar recuperação direta iFonte:', erro.message);
      return res.status(500).json({ erro: 'Não foi possível iniciar a recuperação iFonte.' });
    }
  }

  async function executarManual(req, res, action) {
    const method = action === 'preview' ? 'preview' : 'sync';
    if (!aplicadorManual || typeof aplicadorManual[method] !== 'function') {
      return res.status(503).json({ erro: 'Aplicador manual iFonte não está configurado.' });
    }

    const scope = validarEscopo(req.body?.scope);
    const products = req.body?.products;
    if (!scope || !Array.isArray(products) || products.length !== scope.observedResults) {
      return res.status(400).json({ erro: 'Escopo manual incompleto ou inválido.' });
    }

    const startedAt = new Date();
    try {
      const resultado = await aplicadorManual[method]({ scope, products });
      if (!resultado || !Array.isArray(resultado.candidates) || !resultado.totals ||
          !['completed', 'blocked', 'partial'].includes(resultado.status || 'completed')) {
        throw new Error('O aplicador manual retornou um resultado inválido.');
      }

      const status = resultado.status || 'completed';
      const failureCode = status === 'completed' ? undefined
        : status === 'blocked' ? 'INVALID_PRODUCT' : 'COLLECTION_FAILED';
      const execution = {
        mode: action === 'preview' ? 'dry_run' : 'apply',
        trigger: action === 'preview' ? 'manual_preview' : 'manual_sync',
        status,
        startedAt,
        completedAt: new Date(),
        scope,
        totals: totaisExecucao(resultado.totals),
        ...(failureCode ? { failureCode } : {}),
        falhas: failureCode
          ? [{ failureCode, mensagem: `Execução manual finalizada com status ${status}.` }]
          : []
      };
      await modeloExecucao.create(execution);
      const httpStatus = Number(resultado.totals.invalid) > 0 ? 400 : 200;
      return res.status(httpStatus).json({
        sucesso: httpStatus === 200,
        execucao: execution,
        candidates: resultado.candidates
      });
    } catch (erro) {
      console.error(`Erro na execução manual iFonte (${action}):`, erro.message);
      return res.status(500).json({ erro: 'Não foi possível concluir a operação manual iFonte.' });
    }
  }

  router.post('/manual-preview', autenticarSnapshot, limiter, express.json({ limit: '10mb' }),
    (req, res) => executarManual(req, res, 'preview'));
  router.post('/manual-sync', autenticarSnapshot, limiter, express.json({ limit: '10mb' }),
    (req, res) => executarManual(req, res, 'sync'));

  router.post('/diagnostics', autenticarSnapshot, limiter, express.json({ limit: '16kb' }), async (req, res) => {
    const body = req.body || {};
    const scope = validarEscopo(body.scope, { diagnostico: true });
    const trigger = body.trigger || 'scheduled';
    if (!failureCodes.has(body.failureCode) || typeof body.message !== 'string' ||
        !body.message.trim() || body.message.length > 500 || !scope || !triggers.has(trigger)) {
      return res.status(400).json({ erro: 'Diagnóstico iFonte inválido ou excede os limites permitidos.' });
    }

    const data = new Date();
    try {
      await modeloExecucao.create({
        mode: 'diagnostic',
        trigger,
        status: 'failed',
        startedAt: data,
        completedAt: data,
        scope,
        failureCode: body.failureCode,
        falhas: [{ failureCode: body.failureCode, mensagem: body.message.trim() }]
      });
      return res.status(201).json({ sucesso: true });
    } catch (erro) {
      console.error('Erro ao registrar diagnóstico iFonte:', erro.message);
      return res.status(500).json({ erro: 'Não foi possível registrar o diagnóstico iFonte.' });
    }
  });

  router.post('/manual-run', requireAdmin, limiter, express.json({ limit: '16kb' }), async (req, res) => {
    if (!verificarExecucaoExistente(req, res)) return;
    let entrada;
    try {
      entrada = validarEntradaManual(req.body || {});
    } catch (erro) {
      return res.status(400).json({ erro: erro.message });
    }
    return iniciarExecucao(res, entrada);
  });

  router.get('/manual-run/:id', requireAdmin, async (req, res) => {
    if (!/^[a-f\d]{24}$/i.test(req.params.id)) {
      return res.status(400).json({ erro: 'Identificador de execução iFonte inválido.' });
    }
    try {
      const execucao = await modeloExecucao.findById(req.params.id).lean();
      if (!execucao || !['manual_preview', 'manual_sync'].includes(execucao.trigger)) {
        return res.status(404).json({ erro: 'Execução manual iFonte não encontrada.' });
      }
      return res.json({ execucao, candidates: execucao.candidates || [] });
    } catch (erro) {
      console.error('Erro ao buscar execução iFonte:', erro.message);
      return res.status(500).json({ erro: 'Não foi possível buscar a execução iFonte.' });
    }
  });

  router.get('/historico', requireAdmin, async (req, res) => {
    const rawLimit = req.query.limite;
    const limite = rawLimit === undefined ? 30 : Number(rawLimit);
    if (!Number.isInteger(limite) || limite < 1 || limite > 100) {
      return res.status(400).json({ erro: 'limite deve ser um inteiro entre 1 e 100.' });
    }

    try {
      const execucoes = await modeloExecucao.find()
        .sort({ startedAt: -1 })
        .limit(limite)
        .lean();
      return res.json({ execucoes });
    } catch (erro) {
      console.error('Erro ao consultar histórico iFonte:', erro);
      return res.status(500).json({ erro: 'Não foi possível consultar o histórico iFonte.' });
    }
  });

  router.post('/snapshot', autenticarSnapshot, limiter, express.json({ limit: '10mb' }), async (req, res) => {
    if (!aplicadorSnapshot) {
      return res.status(503).json({ erro: 'Aplicador de snapshots iFonte não está configurado.' });
    }

    const startedAt = new Date();
    try {
      validarSnapshot(req.body?.snapshot, req.body?.cobertura);
    } catch (erro) {
      return res.status(400).json({ erro: erro.message });
    }

    try {
      const execucao = await aplicadorSnapshot.executar({
        snapshot: req.body.snapshot,
        cobertura: req.body.cobertura
      });
      if (execucao?.status !== 'completed') {
        throw new Error('Aplicação do snapshot não foi concluída.');
      }
      return res.json({ sucesso: true, execucao });
    } catch (erro) {
      console.error('Erro ao aplicar snapshot iFonte:', erro.message);
      try {
        await modeloExecucao.create({
          mode: 'apply',
          status: 'failed',
          startedAt,
          completedAt: new Date(),
          falhas: [{ mensagem: 'Falha ao aplicar o snapshot iFonte.' }]
        });
      } catch (erroHistorico) {
        console.error('Erro ao registrar falha da sincronização iFonte:', erroHistorico.message);
      }
      return res.status(500).json({ erro: 'Não foi possível aplicar o snapshot iFonte.' });
    }
  });

  router.post('/sincronizar', requireAdmin, limiter, (req, res) => {
    return res.status(410).json({
      erro: 'Sincronização direta desativada. Execute o workflow de monitoramento iFonte.'
    });
  });

  router.use((erro, req, res, next) => {
    if (erro.type === 'entity.too.large') {
      return res.status(413).json({ erro: 'Payload iFonte excede o limite de 10 MiB.' });
    }
    if (erro.type === 'entity.parse.failed') {
      return res.status(400).json({ erro: 'JSON iFonte inválido.' });
    }
    return next(erro);
  });

  return router;
}

module.exports = criarRotasIfonte;