const Groq = require('groq-sdk');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { completarOpenAI } = require('./openaiLista');

const SYSTEM_INSTRUCTION = 'Você extrai dados de listas de produtos e retorna APENAS JSON válido. Nunca adicione textos ou explicações fora do JSON.';
const MAX_TOKENS = 4096;

function statusDoErro(error) {
  return Number(error?.status || error?.statusCode || error?.response?.status);
}

function mensagemSeguraDoErro(provider, error) {
  const status = statusDoErro(error);
  if (status === 401) return `A chave cadastrada para ${provider} é inválida ou foi revogada.`;
  if (status === 429) return `O limite de uso de ${provider} foi atingido.`;
  if (status === 400 || status === 403 || status === 404) {
    return `Verifique o modelo e as permissões da chave cadastrada para ${provider}.`;
  }
  return `Não foi possível processar o lote com ${provider}. Tente novamente.`;
}

async function processarLoteIa({ loteTexto, contexto, sessao, apiKey }, {
  groqClientFactory = key => new Groq({ apiKey: key }),
  googleClientFactory = key => new GoogleGenerativeAI(key),
  openaiCompleter = completarOpenAI
} = {}) {
  const provider = sessao.provedorIa;
  const prompt = `Categoria atual: ${contexto || 'Geral'}

Você é um processador de produtos. Extraia TODOS os produtos da lista abaixo.
REGRAS OBRIGATÓRIAS:
1. Retorne SOMENTE JSON válido, sem explicações, sem texto adicional
2. Siga EXATAMENTE este formato:
{"categorias":[{"nomeCategoria":"NOME DA CATEGORIA","produtos":[{"nome":"nome completo","cor":"cor","capacidade":"ex: 256GB","preco":"R$ X.XXX,XX","imagemUrl":"link de busca do produto","descricao":"especificações técnicas"}]}]}

Lista de produtos:
${loteTexto}`;

  let textoResposta;
  try {
    if (provider === 'openai') {
      const resposta = await openaiCompleter({
        messages: [
          { role: 'system', content: SYSTEM_INSTRUCTION },
          { role: 'user', content: prompt }
        ],
        model: sessao.modeloIa,
        max_completion_tokens: MAX_TOKENS,
        response_format: { type: 'json_object' }
      }, apiKey);
      textoResposta = resposta.choices?.[0]?.message?.content;
    } else if (provider === 'groq') {
      const client = groqClientFactory(apiKey);
      const resposta = await client.chat.completions.create({
        messages: [
          { role: 'system', content: SYSTEM_INSTRUCTION },
          { role: 'user', content: prompt }
        ],
        model: sessao.modeloIa,
        temperature: 0.05,
        max_tokens: MAX_TOKENS,
        response_format: { type: 'json_object' }
      });
      textoResposta = resposta.choices?.[0]?.message?.content;
    } else if (provider === 'google') {
      const client = googleClientFactory(apiKey);
      const model = client.getGenerativeModel({
        model: sessao.modeloIa,
        systemInstruction: SYSTEM_INSTRUCTION,
        generationConfig: { responseMimeType: 'application/json', maxOutputTokens: MAX_TOKENS }
      });
      const resposta = await model.generateContent(prompt);
      textoResposta = resposta.response.text();
    } else {
      throw new Error('Provedor de IA inválido.');
    }
  } catch (error) {
    if (provider === 'openai') throw error;
    throw new Error(mensagemSeguraDoErro(provider === 'google' ? 'Google Gemini' : 'Groq', error));
  }

  if (typeof textoResposta !== 'string' || !textoResposta.trim()) {
    throw new Error('A IA retornou uma resposta vazia.');
  }

  let resultado;
  try {
    resultado = JSON.parse(textoResposta);
  } catch {
    throw new Error('A IA retornou um JSON inválido. Tente novamente com uma lista menor.');
  }
  if (!resultado || !Array.isArray(resultado.categorias)) {
    throw new Error('A IA retornou dados em um formato inválido.');
  }
  return resultado;
}

module.exports = { processarLoteIa };
