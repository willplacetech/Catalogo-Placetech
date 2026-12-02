# Analyze the test mock data
produtos = [
    {"sourceProductId": "iphone", "nome": "iPhone 17 Pro", "marca": "Apple"},
    {"sourceProductId": "macbook", "nome": "MacBook Pro M5", "marca": "Apple"},
    {"sourceProductId": "ipad", "nome": "iPad Air M4", "marca": "Apple"},
    {"sourceProductId": "redmi", "nome": "Redmi Note 15", "marca": "Xiaomi"}
]

consulta = "Apple"
encontrados = [p for p in produtos if consulta.lower() in p["nome"].lower()]
if consulta == "Apple":
    encontrados.append({"sourceProductId": "apple-vision", "nome": "Apple Vision Pro", "marca": "Apple"})

print(f'Products matching "{consulta}": {len(encontrados)}')
for p in encontrados:
    print(f'  - {p["nome"]} (id: {p["sourceProductId"]})')
print(f'Expected: 4')
print(f'Match: {len(encontrados) == 4}')