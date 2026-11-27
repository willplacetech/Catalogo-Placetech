function normalizarPreco(valor) {
  if (valor === null || valor === undefined || valor === '') return 0;

  const entrada = String(valor).trim();
  if (!entrada) return 0;

  const semSimbolos = entrada.replace(/[^0-9,.-]/g, '');
  if (!semSimbolos || semSimbolos === '-' || semSimbolos === '.' || semSimbolos === ',') return 0;

  let sinal = 1;
  let numero = semSimbolos;
  if (numero.startsWith('-')) {
    sinal = -1;
    numero = numero.slice(1);
  }

  const temVirgula = numero.includes(',');
  const temPonto = numero.includes('.');

  let valorNumerico;

  if (temVirgula && temPonto) {
    valorNumerico = Number(numero.replace(/\./g, '').replace(',', '.'));
  } else if (temVirgula) {
    const partes = numero.split(',');
    if (partes.length > 2) {
      valorNumerico = Number(partes.join('').replace(/(\d+)(\d{2})$/, '$1.$2'));
    } else {
      valorNumerico = Number(numero.replace(',', '.'));
    }
  } else if (temPonto) {
    const partes = numero.split('.');
    if (partes.length > 2) {
      valorNumerico = Number(partes.join(''));
    } else {
      valorNumerico = Number(numero);
    }
  } else {
    valorNumerico = Number(numero);
  }

  if (!Number.isFinite(valorNumerico)) return 0;

  const valorAbsoluto = Math.abs(valorNumerico);
  if (!/[.,]/.test(entrada) && valorAbsoluto >= 100000 && Number.isInteger(valorNumerico) && valorNumerico % 100 === 0) {
    const corrigido = valorNumerico / 100;
    if (corrigido >= 1 && corrigido <= 50000) {
      valorNumerico = corrigido;
    }
  }

  return Number((valorNumerico * sinal).toFixed(2));
}

function calcularPrecoComMargem(custo, margem) {
  const custoNumerico = Number(custo);
  const margemNumerica = Number(margem);
  if (!Number.isFinite(custoNumerico) || custoNumerico <= 0) throw new Error('Custo inválido.');
  if (!Number.isFinite(margemNumerica)) throw new Error('Margem inválida.');
  const precoFinal = Number((custoNumerico + margemNumerica).toFixed(2));
  if (precoFinal <= 0) throw new Error('O preço final deve ser positivo.');
  return precoFinal;
}

function calcularMargem(precoVenda, custo) {
  const venda = Number(precoVenda);
  const custoNumerico = Number(custo);
  if (!Number.isFinite(venda) || venda <= 0) throw new Error('Preço de venda inválido.');
  if (!Number.isFinite(custoNumerico) || custoNumerico <= 0) throw new Error('Custo inválido.');
  return Number((venda - custoNumerico).toFixed(2));
}

function normalizarMargem(valor) {
  if (typeof valor === 'number' && Number.isFinite(valor)) return Number(valor.toFixed(2));
  if (typeof valor !== 'string' || !valor.trim() || !/\d/.test(valor)) {
    throw new Error('Margem inválida.');
  }
  const margem = normalizarPreco(valor);
  if (!Number.isFinite(margem)) throw new Error('Margem inválida.');
  return margem;
}

module.exports = { normalizarPreco, normalizarMargem, calcularPrecoComMargem, calcularMargem };
