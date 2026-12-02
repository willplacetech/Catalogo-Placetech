async function iniciarServidor({ conectar, prepararIndices, iniciar } = {}) {
  if (typeof conectar !== 'function' || typeof prepararIndices !== 'function' ||
      typeof iniciar !== 'function') {
    throw new Error('conectar, prepararIndices e iniciar são funções obrigatórias.');
  }

  await conectar();
  await prepararIndices();
  return iniciar();
}

module.exports = { iniciarServidor };
