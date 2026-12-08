#!/usr/bin/env python3
"""Script Python para sincronização iFonte - versão com handling de rate limit"""

raise SystemExit('Coleta iFonte desativada porque o site de origem foi removido.')

import os
import sys
import re
import json
import time
import logging
from datetime import datetime
from typing import Optional, Dict, List, Any

import httpx
import asyncio
from pymongo import MongoClient
from dotenv import load_dotenv

load_dotenv()

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

MONGODB_URI = os.getenv('MONGODB_URI')
if not MONGODB_URI and len(sys.argv) > 1:
    MONGODB_URI = sys.argv[1]
if not MONGODB_URI:
    logger.error("MONGODB_URI nao configurada")
    sys.exit(1)

URL_BASE = 'https://ifonte.com/'
HOST_IMAGENS = 'cbtxozpvwesjbbqeefmb.supabase.co'
MARCAS = ['Apple', 'Xiaomi', 'Garmin']

PAT_CLASSIFICAR = {
    'Apple': r'^(apple|iphone|ipad|macbook|mac mini|mac studio|imac|airpods|airtag|homepod)\b',
    'Xiaomi': r'^(xiaomi|redmi|poco)\b',
    'Garmin': r'^(?:gps\s+)?garmin\b',
}


def classificar_marca(nome):
    if not nome:
        return None
    v = str(nome).strip().lower()
    for m, p in PAT_CLASSIFICAR.items():
        if re.match(p, v):
            return m
    return None


def validar_imagem(url):
    if not url:
        return False
    try:
        from urllib.parse import urlparse
        u = urlparse(url)
        return u.scheme == 'https' and u.hostname == HOST_IMAGENS and u.path.startswith('/storage/v1/object/public/produtos/')
    except Exception as e:
        logger.error(f"Erro ao validar imagem: {e}")
        return False


async def busca_api_com_retry(marca, cliente, tentativas=3):
    """Busca da API iFonte com retry exponencial para 429"""
    for tentativa in range(tentativas):
        try:
            # Delay inicial maior para evitar 429 imediato
            if tentativa > 0:
                espera = 15 * (2 ** (tentativa - 1))  # 15s, 30s, 45s
                logger.warning(f"429 Rate Limit - esperando {espera}s antes de retry {tentativa + 1}")
                await asyncio.sleep(espera)
            
            r = await cliente.get(f'{URL_BASE}rpc/ifonte_guest_catalog', params={'marca': marca}, timeout=30)
            
            if r.status_code == 429:
                if tentativa < tentativas - 1:
                    continue
                return None, '429 Rate Limit excedido após todas tentativas'
            
            if r.status_code != 200:
                return None, f'HTTP {r.status_code}'
            
            data = r.json()
            if not data or 'products' not in data:
                return None, 'Sem produtos na resposta'
            return data, None
            
        except Exception as e:
            if tentativa < tentativas - 1:
                await asyncio.sleep(10)
                continue
            return None, str(e)
    
    return None, 'Max tentativas sem sucesso'


def parse_produtos(data, marca):
    produtos = []
    for p in data.get('products', []):
        nome = str(p.get('name', '') or '').strip()
        spid = str(p.get('id', '') or '').strip()
        if not nome or not spid:
            continue
        mc = classificar_marca(nome)
        if marca and mc != marca:
            continue
        foto = p.get('photo', '')
        img_ok = validar_imagem(foto) if foto else False
        produtos.append({
            'sourceProductId': spid,
            'nome': nome,
            'marca': mc,
            'imagem': foto if img_ok else '',
        })
    return produtos


async def main():
    logger.info("Iniciando sincronizacao Python iFonte")
    
    cli = httpx.AsyncClient()
    mg = MongoClient(MONGODB_URI, serverSelectionTimeoutMS=5000)
    mg.admin.command('ping')
    
    col = mg['catalogo']['produtos']
    now = datetime.utcnow()
    
    # Delay inicial para "esquentar" o rate limit
    await asyncio.sleep(5)
    
    for marca in MARCAS:
        logger.info(f"Processando marca: {marca}")
        
        data, err = await busca_api_com_retry(marca, cli, tentativas=2)
        
        if err:
            logger.error(f"Erro ao buscar {marca}: {err}")
            # Delay maior entre marcas
            await asyncio.sleep(20)
            continue
        
        prods = parse_produtos(data, marca)
        logger.info(f"{marca}: {len(prods)} produtos validos")
        
        for prod in prods:
            existing = col.find_one({'ifonteSync.sourceProductId': prod['sourceProductId']})
            if existing:
                col.update_one({'_id': existing['_id']},
                    {'$set': {'nome': prod['nome'], 'marca': prod['marca'],
                              'ifonteSync.status': 'updated', 'ifonteSync.lastAttemptAt': now,
                              'ifonteSync.sourceProductId': prod['sourceProductId'],
                              'offerUrl': f'https://ifonte.com/#/lojista/produtos/{prod["sourceProductId"]}'}})
            else:
                col.insert_one({
                    'nome': prod['nome'], 'marca': prod['marca'],
                    'catalogoStatus': 'rascunho', 'disponivel': False,
                    'ifonteSync': {'status': 'updated', 'lastAttemptAt': now,
                                  'sourceProductId': prod['sourceProductId'],
                                  'offerUrl': f'https://ifonte.com/#/lojista/produtos/{prod["sourceProductId"]}',
                                  'message': 'Importado via sincronizacao Python'},
                    'imagem': prod['imagem'],
                })
            logger.info(f"  Atualizado: {prod['nome'][:50]}")
        
        # Delay grande entre marcas para respeitar quota da API
        await asyncio.sleep(30)
    
    await cli.aclose()
    mg.close()
    logger.info("Sincronizacao Python concluida")


if __name__ == '__main__':
    asyncio.run(main())