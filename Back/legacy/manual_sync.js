const mongoose = require('mongoose');

// Connect directly with the URI
mongoose.connect('mongodb+srv://wilquerfigueiredo_db_user:OneVWf6icOuxJsSM@catalogo.sya4fy0.mongodb.net', { dbName: 'catalogo' })
  .then(() => console.log('Connected to MongoDB'))
  .catch(err => console.error('MongoDB connection error:', err.message));