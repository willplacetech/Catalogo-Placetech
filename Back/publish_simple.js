// Simple script to publish all draft products
// Uses the same approach as the existing server.js

require('dotenv').config();
const mongoose = require('mongoose');

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb+srv://wilquerfigueiredo_db_user:OneVWf6icOuxJsSM@catalogo.sya4fy0.mongodb.net/catalogo';

mongoose.connect(MONGODB_URI)
  .then(() => {
    console.log('Connected to MongoDB Atlas');
    const Produto = mongoose.model('Produto', new mongoose.Schema({}, { strict: false }));
    
    return Produto.updateMany({ catalogoStatus: 'rascunho' }, { 
      $set: { catalogoStatus: 'publicado', disponivel: true } 
    });
  })
  .then(r => {
    console.log('Updated:', r.modifiedCount, 'products');
    mongoose.disconnect();
  })
  .catch(e => {
    console.error('Error:', e);
    mongoose.disconnect();
  });
