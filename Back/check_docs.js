// Check what's actually in the database
require('dotenv').config();
const mongoose = require('mongoose');

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb+srv://wilquerfigueiredo_db_user:OneVWf6icOuxJsSM@catalogo.sya4fy0.mongodb.net/catalogo';

mongoose.connect(MONGODB_URI)
  .then(() => {
    console.log('Connected to MongoDB Atlas');
    // Just count all documents
    const Produto = mongoose.model('Produto', new mongoose.Schema({}, { strict: false }));
    return Produto.find({}).limit(3).lean();
  })
  .then(docs => {
    console.log('Sample docs:', JSON.stringify(docs, null, 2));
    return mongoose.disconnect();
  })
  .catch(e => {
    console.error('Error:', e);
    mongoose.disconnect();
  });
