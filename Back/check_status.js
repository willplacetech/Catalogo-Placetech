// Check product statuses in database - using the actual model
require('dotenv').config();
const mongoose = require('mongoose');
const Produto = require('./models/Produto');

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb+srv://wilquerfigueiredo_db_user:OneVWf6icOuxJsSM@catalogo.sya4fy0.mongodb.net/catalogo';

mongoose.connect(MONGODB_URI)
  .then(() => {
    console.log('Connected to MongoDB Atlas');
    // Count by status
    return Promise.all([
      Produto.countDocuments({ catalogoStatus: 'rascunho' }),
      Produto.countDocuments({ catalogoStatus: 'publicado' }),
      Produto.countDocuments({ disponivel: true }),
      Produto.countDocuments({ disponivel: false })
    ]);
  })
  .then(counts => {
    console.log('Rascunho:', counts[0]);
    console.log('Publicado:', counts[1]);
    console.log('Disponivel true:', counts[2]);
    console.log('Disponivel false:', counts[3]);
    console.log('Total:', counts[0] + counts[1]);
  })
  .then(() => mongoose.disconnect())
  .catch(e => {
    console.error('Error:', e);
    mongoose.disconnect();
  });
