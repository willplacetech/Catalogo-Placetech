require('./config/database');
const Produto = require('./models/Produto');

Produto.updateMany({ catalogoStatus: 'rascunho' }, { $set: { catalogoStatus: 'publicado', disponivel: true } })
  .then(r => console.log('Updated:', r.modifiedCount, 'products'))
  .catch(e => console.error('Error:', e));