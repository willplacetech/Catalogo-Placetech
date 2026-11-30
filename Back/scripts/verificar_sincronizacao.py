#!/usr/bin/env python3
"""Verifica status de sincronização e validade de produtos no MongoDB"""

import sys
import os
from pymongo import MongoClient

MONGODB_URI = os.getenv('MONGODB_URI')
if not MONGODB_URI:
    MONGODB_URI = sys.argv[1] if len(sys.argv) > 1 else None

if not MONGODB_URI:
    print("MONGODB_URI not provided (use: python verificar_sincronizacao.py <uri>)")
    sys.exit(1)

try:
    uri_com_banco = MONGODB_URI.rstrip('/') + '/catalogo'
    client = MongoClient(uri_com_banco)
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
    
    print("Sync and Products Summary:")
    print(f"Total products: {total}")
    print(f"With image: {with_imagem}")
    print(f"Without image: {sem_imagem}")
    print(f"Without name: {sem_nome}")
    
    # Verificar produtos sem imagem mas com nome
    produtos_sem_img_com_nome = col.count_documents({
        "$and": [
            {"$or": [
                {"imagem": {"$exists": False}},
                {"imagem": ""},
                {"imagem": None}
            ]},
            {"nome": {"$exists": True, "$ne": None}},
            {"nome": {"$ne": ""}}
        ]
    })
    print(f"Products with name but no image: {produtos_sem_img_com_nome}")
    
    # Top 10 produtos por nome (para debug)
    print("\nProduct sample (sorted by name):")
    for prod in col.find().limit(10).sort("nome", 1):
        nome = prod.get('nome', 'Sem nome')[:50]
        img = prod.get('imagem', 'N/A')
        img_str = str(img)[:80] if img else 'N/A'
        print(f"  - {nome}... | Image: {img_str}")
    
    client.close()
    
except Exception as e:
    print(f"❌ Erro: {e}")
    import traceback
    traceback.print_exc()