const crypto = require('crypto');
const mongoose = require('mongoose');
const TradeIn = require('../models/TradeIn');
const ConfiguracaoTroca = require('../models/ConfiguracaoTroca');
const { isAdmin } = require('../middleware/auth');
const cloudinaryTroca = require('../utils/cloudinaryTroca');
const { trocasCsv } = require('../utils/trocasCsv');
const { numeroMinimoIphone, iphoneElegivel } = require('../utils/modeloIphone');

const STATUS = ['pendente', 'em_avaliacao', 'aprovado', 'rejeitado', 'concluido'];
const MODELO_MINIMO_TROCA_PADRAO = 'iPhone 14';
const hashToken = token => crypto.createHash('sha256').update(token).digest('hex');

function erroHttp(status, message) { return Object.assign(new Error(message), { status }); }

function podeConsultar(solicitacao, req) {
  if (isAdmin(req.auth)) return true;
  if (req.user && solicitacao.userId && String(solicitacao.userId) === String(req.user._id)) return true;
  if (solicitacao.userId) return false;
  const token = req.get('X-Troca-Token');
  if (!token || !solicitacao.acessoTokenHash) return false;
  const recebido = Buffer.from(hashToken(token));
  const salvo = Buffer.from(solicitacao.acessoTokenHash);
  return recebido.length === salvo.length && crypto.timingSafeEqual(recebido, salvo);
}

async function carregarAcessivel(req, id = req.params.id) {
  if (!mongoose.isObjectIdOrHexString(id)) throw erroHttp(400, 'ID de solicitação inválido');
  const solicitacao = await TradeIn.findById(id).select('+acessoTokenHash');
  if (!solicitacao || !podeConsultar(solicitacao, req)) throw erroHttp(404, 'Solicitação não encontrada');
  return solicitacao;
}

function responderErro(res, erro) {
  if (erro.code === 11000) return res.status(409).json({ sucesso: false, error: 'Já existe uma solicitação para este IMEI' });
  if (erro.name === 'ValidationError' || erro.name === 'CastError') {
    return res.status(400).json({ sucesso: false, error: erro.message });
  }
  return res.status(erro.status || 500).json({ sucesso: false, error: erro.status ? erro.message : 'Não foi possível processar a solicitação de troca' });
}

function dadosPublicos(solicitacao) {
  const dados = solicitacao.toObject ? solicitacao.toObject() : { ...solicitacao };
  delete dados.acessoTokenHash;
  delete dados.cloudinaryAssets;
  return dados;
}

function validarStatus(status) {
  if (!STATUS.includes(status)) throw erroHttp(400, 'Status inválido');
}

function validarValorOferta(valorOferta) {
  if (typeof valorOferta !== 'number' || !Number.isFinite(valorOferta) || valorOferta < 0) throw erroHttp(400, 'Valor de oferta deve ser um número maior ou igual a zero');
}

function validarMotivoRejeicao(motivoRejeicao) {
  if (typeof motivoRejeicao !== 'string' || motivoRejeicao.length > 2000) throw erroHttp(400, 'Motivo de rejeição inválido');
}

function aplicarCamposStatus(campos, status, valorOferta, motivoRejeicao) {
  if (status === 'aprovado' && valorOferta === undefined) throw erroHttp(400, 'Informe valorOferta para aprovar a solicitação');
  if (status === 'rejeitado' && !motivoRejeicao) throw erroHttp(400, 'Informe motivoRejeicao para rejeitar a solicitação');
  if (status === 'aprovado') campos.motivoRejeicao = '';
  if (status === 'rejeitado') campos.valorOferta = null;
  if (['pendente', 'em_avaliacao'].includes(status)) { campos.valorOferta = null; campos.motivoRejeicao = ''; }
}

function construirEvento(status, valorOferta, motivoRejeicao) {
  return { status, data: new Date(), valorOferta: status === 'aprovado' ? valorOferta : null,
    motivoRejeicao: status === 'rejeitado' ? motivoRejeicao : '' };
}

exports.atualizarStatus = async (req, res) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) throw erroHttp(400, 'ID de solicitação inválido');
    const { status, valorOferta, motivoRejeicao } = req.body || {};
    validarStatus(status);
    const campos = { status };
    if (valorOferta !== undefined) {
      validarValorOferta(valorOferta);
      campos.valorOferta = valorOferta;
    }
    if (motivoRejeicao !== undefined) {
      validarMotivoRejeicao(motivoRejeicao);
      campos.motivoRejeicao = motivoRejeicao.trim();
    }
    aplicarCamposStatus(campos, status, valorOferta, motivoRejeicao);
    const evento = construirEvento(status, valorOferta, motivoRejeicao);
    const solicitacao = await TradeIn.findByIdAndUpdate(req.params.id, { $set: campos, $push: { historico: evento } }, { new: true, runValidators: true });
    if (!solicitacao) throw erroHttp(404, 'Solicitação não encontrada');
    res.json({ sucesso: true, solicitacao: dadosPublicos(solicitacao) });
  } catch (erro) { responderErro(res, erro); }
};

exports.carregarAcessivel = carregarAcessivel;
exports.responderErro = responderErro;