function numeroMinimoIphone(modelo) {
  const match = typeof modelo === 'string' && modelo.trim().match(/^iPhone\s+(\d{1,2})$/i);
  return match ? Number(match[1]) : null;
}

function numeroIphone(modelo) {
  const match = typeof modelo === 'string' && modelo.trim().match(
    /^iPhone\s+(\d{1,2})(?:e|\s+(?:mini|plus|pro(?:\s+max)?|air))?$/i
  );
  return match ? Number(match[1]) : null;
}

function iphoneElegivel(modelo, modeloMinimoAceito = 'iPhone 14') {
  const minimo = numeroMinimoIphone(modeloMinimoAceito);
  const numero = numeroIphone(modelo);
  return numero !== null && minimo !== null && numero >= minimo;
}

module.exports = { numeroMinimoIphone, iphoneElegivel };
