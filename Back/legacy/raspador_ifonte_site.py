#!/usr/bin/env python3
"""Python web scraper for iFonte website - directly scraping pages, not API"""

raise SystemExit('Coleta iFonte desativada porque o site de origem foi removido.')

import os
import sys
import re
import json
import time
import logging
from datetime import datetime
from typing import Optional, Dict, List, Any

from bs4 import BeautifulSoup
import httpx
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

# Configuration matching Node.js ifontePublicCrawler.js
BASE_URL = 'https://ifonte.com/'
MARCAS = ['Apple', 'Xiaomi', 'Garmin']

# Brand classification patterns (same as Node.js)
PAT_CLASSIFICAR = {
    'Apple': r'^(apple|iphone|ipad|macbook|mac mini|mac studio|imac|airpods|airtag|homepod)\b',
    'Xiaomi': r'^(xiaomi|redmi|poco)\b',
    'Garmin': r'^(?:gps\s+)?garmin\b',
}


def classificar_marca(nome: str):
    if not nome:
        return None
    v = str(nome).strip().lower()
    for m, p in PAT_CLASSIFICAR.items():
        if re.match(p, v):
            return m
    return None


def validar_imagem_ifonte(url: str) -> bool:
    try:
        from urllib.parse import urlparse
        u = urlparse(url)
        return u.scheme == 'https' and u.hostname == 'cbtxozpvwesjbbqeefmb.supabase.co' and u.path.startswith('/storage/v1/object/public/produtos/')
    except Exception as e:
        logger.error(f"Erro ao validar imagem iFonte: {e}")
        return False


async def fetch_pagina(url: str, cliente: httpx.AsyncClient) -> str:
    try:
        r = await cliente.get(url, timeout=30)
        if r.status_code == 429:
            logger.warning(f"429 Rate Limit em {url}, esperando 30s")
            await asyncio.sleep(30)
            r = await cliente.get(url, timeout=30)
        return r.text
    except Exception as e:
        logger.error(f"Erro ao fetch {url}: {e}")
        return ""


def extrair_nome_produto(el) -> Optional[str]:
    """Extrai o nome do produto de um elemento HTML."""
    nome_elem = el.select_one('.name, .product-name, h3, h4') or el.find(['h3', 'h4', 'h2'])
    return nome_elem.get_text(strip=True) if nome_elem else None

def extrair_id_produto(el) -> str:
    """Extrai o ID do produto da URL do link."""
    link = el.select_one('a') or el.find('a')
    if not link or not link.get('href'):
        return ''
    href = link['href']
    id_match = re.search(r'[?&]id=([^&]+)', href)
    if id_match:
        return id_match.group(1)
    id_match2 = re.search(r'/produto/([^/]+)', href)
    if id_match2:
        return id_match2.group(1)
    return ''

def extrair_imagem_produto(el) -> tuple:
    """Extrai e valida a imagem do produto."""
    img_elem = el.select_one('img.product-image, img') or el.find('img')
    imagem = img_elem['src'] if img_elem and img_elem.get('src') else ''
    img_valida = validar_imagem_ifonte(imagem) if imagem else False
    return imagem, img_valida

def extrair_preco_produto(el) -> float:
    """Extrai o preço do produto."""
    preco_elem = el.select_one('.price, .product-price, .current-price') or el.find(class_=lambda x: x and 'price' in x.lower())
    preco = 0
    if preco_elem:
        preco_texto = preco_elem.get_text()
        preco_num = re.sub(r'[^\d.,]', '', preco_texto)
        try:
            preco = float(preco_num.replace(',', '.'))
        except:
            preco = 0
    return preco

def parse_html_lista(html: str, marca_busca: str) -> List[Dict]:
    """Parseia o HTML da página de lista da iFonte"""
    soup = BeautifulSoup(html, 'html.parser')
    produtos = []
    
    # Procurar por elementos de produto
    product_elements = soup.select('.product, .produto, .item-product') or soup.find_all('div', class_=lambda x: x and 'product' in x.lower())
    
    if not product_elements:
        product_elements = soup.find_all(['div', 'article'], class_=True)
    
    for el in product_elements:
        try:
            nome = extrair_nome_produto(el)
            if not nome:
                continue
            
            marca = classificar_marca(nome)
            if marca_busca and marca != marca_busca:
                continue
            
            source_product_id = extrair_id_produto(el)
            imagem, img_valida = extrair_imagem_produto(el)
            
            preco = extrair_preco_produto(el)
            
            produtos.append({
                'sourceProductId': source_product_id,
                'nome': nome,
                'marca': marca,
                'imagem': imagem if img_valida else '',
                'preco': preco,
            })
        except Exception as e:
            logger.debug(f"Erro ao parsear elemento: {e}")
            continue
    
    return produtos


async def main():
    logger.info("Iniciando raspador iFonte - site directo")
    
    cliente = httpx.AsyncClient()
    mg = MongoClient(MONGODB_URI, serverSelectionTimeoutMS=5000)
    mg.admin.command('ping')
    col = mg['catalogo']['produtos']
    
    now = datetime.utcnow()
    
    for marca in MARCAS:
        logger.info(f"Rastreando marca: {marca}")
        
        # Delay inicial maior para evitar 429 imediato na primeira requisição
        await asyncio.sleep(25)
        
        # Construir URL de busca da marca
        # O site iFonte pode ter URLs como /marca/Apple ou /search?marca=Apple
        # Nota: o site iFonte parece ser JS-rendered; BeautifulSoup so processa HTML estatico
        url_busca = f'{BASE_URL}?marca={marca}' if '?' not in f'{BASE_URL}?marca={marca}' else f'{BASE_URL}marca/{marca}'
        
        html = await fetch_pagina(url_busca, cliente)
        
        # Delay adicional entre a requisicao e o parse
        await asyncio.sleep(5)
        
        produtos_encontrados = parse_html_lista(html, marca)
        
        logger.info(f"{marca}: {len(produtos_encontrados)} produtos encontrados")
        
        # IDs encontrados nesta sessao
        ids_encontrados = set()
        for prod in produtos_encontrados:
            ids_encontrados.add(prod['sourceProductId'])
            logger.info(f"  - {prod['nome'][:50]}... | Preco: R$ {prod['preco']} | Marca: {prod['marca']}")
        
        # Desativar produtos que NAO estao mais no catalogo iFonte
        # Buscar todos os produtos atuais no MongoDB
        todos_mongo = list(col.find({}))
        ids_mongo = {str(p['ifonteSync']['sourceProductId']) for p in todos_mongo if p.get('ifonteSync', {}).get('sourceProductId')}
        
        # Produtos para desativar (estao no MongoDB mas nao mais no site)
        ids_remover = ids_mongo - ids_encontrados
        logger.info(f"Produtos para desativar (sem no site): {len(ids_remover)}")
        
        for id_remover in ids_remover:
            # Marcar como nao disponivel em vez de deletar
            col.update_one(
                {'ifonteSync.sourceProductId': id_remover},
                {'$set': {
                    'disponivel': False,
                    'catalogoStatus': 'rascunho',
                    'ifonteSync.status': 'not_found',
                    'ifonteSync.lastAttemptAt': now,
                    'ifonteSync.message': 'Produto removido do catalogo iFonte - rastreamento site.'
                }}
            )
            logger.info(f"  Desativado: ID {id_remover[:20]}...")
        
        # Atualizar/criar produtos encontrados
        for prod in produtos_encontrados:
            if not prod['sourceProductId']:
                continue
            
            existing = col.find_one({'ifonteSync.sourceProductId': prod['sourceProductId']})
            
            if existing:
                # Atualizar produto existente
                col.update_one(
                    {'_id': existing['_id']},
                    {'$set': {
                        'nome': prod['nome'],
                        'marca': prod['marca'],
                        'disponivel': True,
                        'catalogoStatus': 'publicado',
                        'ifonteSync.status': 'updated',
                        'ifonteSync.lastAttemptAt': now,
                        'ifonteSync.sourceProductId': prod['sourceProductId'],
                        'ifonteSync.offerUrl': f'{BASE_URL}#/lojista/produtos/{prod["sourceProductId"]}',
                        'ifonteSync.message': 'Atualizado via raspador site.'
                    }}
                )
                logger.info(f"  Atualizado: {prod['nome'][:40]}...")
            else:
                # Criar novo produto
                col.insert_one({
                    'nome': prod['nome'],
                    'marca': prod['marca'],
                    'disponivel': True,
                    'catalogoStatus': 'publicado',
                    'ifonteSync': {
                        'status': 'updated',
                        'lastAttemptAt': now,
                        'sourceProductId': prod['sourceProductId'],
                        'offerUrl': f'{BASE_URL}#/lojista/produtos/{prod["sourceProductId"]}',
                        'message': 'Criado via raspador site.'
                    },
                    'imagem': prod['imagem'],
                    'preco': prod['preco'],
                    'categoria': '',
                    'especs': {},
                    'variants': [],
                    'galeria': [],
                    'linkML': '',
                    'mlId': None,
                    'createdAt': now,
                })
                logger.info(f"  Novo: {prod['nome'][:40]}...")
        
        # Delay between brands (increased to mitigate HTTP 429 rate limit)
        await asyncio.sleep(30)
    
    await cliente.aclose()
    mg.close()
    logger.info("Raspador iFonte concluido")


if __name__ == '__main__':
    import asyncio
    asyncio.run(main())