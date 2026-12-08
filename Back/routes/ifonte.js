const express = require('express');
const rateLimit = require('express-rate-limit');
const { requireAdmin } = require('../middleware/auth');
const { requireIfonteSyncToken } = require('../middleware/ifonteSyncAuth');
const IfonteSyncExecution = require('../models/IfonteSyncExecution');
const { validarSnapshot } = require('../services/ifonteSnapshot');

function criarRotasIfonte(modeloExecucao = IfonteSyncExecution, {
  aplicadorSnapshot = null,
  aplicadorManual = null,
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

  router.post('/manual-run', requireAdmin, (req, res) => res.status(410).json({
    erro: 'Coleta iFonte desativada porque o site de origem foi removido.'
  }));
  router.get('/manual-run/:id', requireAdmin, (req, res) => res.status(410).json({
    erro: 'Coleta iFonte desativada porque o site de origem foi removido.'
  }));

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
      erro: 'Coleta iFonte desativada porque o site de origem foi removido.'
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