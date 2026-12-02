require('dotenv').config();
console.log('MONGODB_URI:', process.env.MONGODB_URI);
console.log('All env:', Object.keys(process.env));