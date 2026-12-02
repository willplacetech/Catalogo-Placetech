const dotenv = require('dotenv');
const result = dotenv.config();
console.log('dotenv config result:', result);
console.log('MONGODB_URI:', process.env.MONGODB_URI);