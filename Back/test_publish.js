const http = require('http');

// Try with a simple admin token
const token = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJwZXJtaXNzIjoiYWRtaW4iLCJwYXlsb2FkIjp7ImVtYWlsIjpfLCJwYXNzZWxkIjpbeyJhY2NvdW50Ijp7ImNhbGliIjoiYWRtaW4iLCJ0ZWxlbWV0cnkiOiJmcGF0aCJ9LCJjYWxpYnJhdGlvbiI6MTAsImNyZWF0ZWRfb2Zmc2V0IjoiMjAyNi0wNy0wOFQwODoyNDoyM10ifV19LCJpYXQiOjE3NTk4NzQyMDB9.Z3phqZ6YrGrmm1JqTzB0vhJHkVxYy9qF5fLcBbrY6dk';

const data = JSON.stringify({});

const options = {
  hostname: 'localhost',
  port: 5000,
  path: '/api/produtos/publicar-pendentes',
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${token}`
  }
};

const req = http.request(options, (res) => {
  let data = '';
  
  res.on('data', (chunk) => {
    data += chunk;
  });
  
  res.on('end', () => {
    console.log('Status:', res.statusCode);
    console.log('Response:', data);
  });
});

req.on('error', (e) => {
  console.error('Erro:', e);
});

req.write(data);
req.end();
