const { classificarMarca } = require('./services/ifontePublicCrawler');
console.log('Apple:', classificarMarca('iPhone 15 Pro'));
console.log('Xiaomi:', classificarMarca('Redmi Note 12'));
console.log('Garmin:', classificarMarca('Garmin GPS'));