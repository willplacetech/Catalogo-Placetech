// Query the produtos collection directly
require('dotenv').config();
const mongoose = require('mongoose');

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb+srv://wilquerfigueiredo_db_user:OneVWf6icOuxJsSM@catalogo.sya4fy0.mongodb.net/catalogo';

mongoose.connect(MONGODB_URI)
  .then(async () => {
    console.log('Connected to MongoDB Atlas');
    const db = mongoose.connection.db;
    
    // Count by status
    const rascunho = await db.collection('produtos').countDocuments({ catalogoStatus: 'rascunho' });
    const publicado = await db.collection('produtos').countDocuments({ catalogoStatus: 'publicado' });
    const dispTrue = await db.collection('produtos').countDocuments({ disponivel: true });
    const dispFalse = await db.collection('produtos').countDocuments({ disponivel: false });
    
    console.log('Rascunho:', rascunho);
    console.log('Publicado:', publicado);
    console.log('Disponivel true:', dispTrue);
    console.log('Disponivel false:', dispFalse);
    console.log('Total:', rascunho + publicado);
    
    // Show sample draft products
    if (rascunho > 0) {
      const samples = await db.collection('produtos').find({ catalogoStatus: 'rascunho' }).limit(3).toArray();
      console.log('Sample rascunho:', JSON.stringify(samples, null, 2));
    }
    
    await mongoose.disconnect();
  })
  .catch(e => {
    console.error('Error:', e);
    mongoose.disconnect();
  });
