#!/usr/bin/env python3
"""Compare MongoDB database state with scraping expectations"""

import sys
import os
sys.path.insert(0, r'C:\Users\user\Documents\Catalogo-Placetech\Back\scripts')

from pymongo import MongoClient

MONGODB_URI = os.getenv('MONGODB_URI')
if not MONGODB_URI:
    MONGODB_URI = sys.argv[1] if len(sys.argv) > 1 else 'mongodb+srv://test:test@cluster0.example.mongodb.net'

try:
    uri_com_banco = MONGODB_URI.rstrip('/') + '/catalogo'
    client = MongoClient(uri_com_banco, serverSelectionTimeoutMS=5000)
    db = client['catalogo']
    col = db['produtos']
    
    total = col.count_documents({})
    with_imagem = col.count_documents({"imagem": {"$exists": True, "$ne": "", "$ne": None}})
    sem_imagem = col.count_documents({
        "$or": [
            {"imagem": {"$exists": False}},
            {"imagem": ""},
            {"imagem": None}
        ]
    })
    sem_nome = col.count_documents({"nome": {"$exists": False}})
    
    print("=== MongoDB Database State ===")
    print(f"Total products: {total}")
    print(f"With image: {with_imagem}")
    print(f"Without image: {sem_imagem}")
    print(f"Without name: {sem_nome}")
    
    # Check disponivel status
    with_disp = col.count_documents({"disponivel": True})
    without_disp = col.count_documents({"disponivel": False})
    print(f"\nWith disponivel=True: {with_disp}")
    print(f"With disponivel=False: {without_disp}")
    
    # Check by marca
    print(f"\n=== Products by marca ===")
    for marca in ['Apple', 'Xiaomi', 'Garmin']:
        count = col.count_documents({"marca": marca})
        print(f"  {marca}: {count}")
    
    # Check catalogoStatus
    print(f"\n=== catalogoStatus distribution ===")
    for status in ['publicado', 'rascunho', 'pending_review']:
        count = col.count_documents({"catalogoStatus": status})
        print(f"  {status}: {count}")
    
    # Sample some products
    print(f"\n=== Sample products (first 5) ===")
    for prod in col.find().limit(5).sort("nome", 1):
        nome = prod.get('nome', 'Sem nome')[:50]
        img = prod.get('imagem', 'N/A')
        img_str = str(img)[:80] if img else 'N/A'
        disp = prod.get('disponivel', 'N/A')
        marca = prod.get('marca', 'N/A')
        print(f"  - {nome}... | Marca: {marca} | Disponivel: {disp} | Image: {img_str}")
    
    client.close()
    
except Exception as e:
    print(f"❌ Erro: {e}")
    import traceback
    traceback.print_exc()
