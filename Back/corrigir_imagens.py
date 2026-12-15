"""corrigir_imagens_rodada3_garmin.py — RODADA 3 (GARMIN): corrige os 3 teclados que ficaram errados na rodada 1 e os 9 produtos do admin sem foto real (logo PlaceTech/Apple).

Problema: a automação antiga (buscar_e_subir.py) associou imagens erradas a
vários produtos — ex.: Forerunner 970 com foto de ferragens, Forerunner 165
com foto de comida, Magic Mouse com arte de Magic: The Gathering, iPhone 17E
com foto de iPhone Pro. O front agora exibe as URLs do Drive (commit 9e4f10e),
então as imagens erradas aparecem no catálogo e no carrossel.

O que este script faz (só para os produtos da lista ALVOS, abaixo):
  1. Busca imagens novas com consultas RESTRITAS (marca + modelo + tipo, e
     site: oficial / Amazon / Mercado Livre / Magazine Luiza).
  2. FILTRA os resultados: só aceita imagem cujo título ou página de origem
     contenha o modelo procurado, e rejeita termos conhecidos de lixo
     (Magic: The Gathering, receita/air fryer, agenda, ferragem etc.).
     Sem resultado relevante -> o produto é PULADO e registrado no relatório.
     Nunca anexa uma imagem aleatória.
  3. Baixa até 3 imagens, sobe para o Google Drive e SUBSTITUI os links
     errados no MongoDB (imagem + galeria + variants[].imagens).
  4. Regra de segurança: URLs do Cloudinary NUNCA são sobrescritas — só
     URLs do Drive (ou campos vazios) são trocadas. Os arquivos antigos do
     Drive NÃO são apagados (a mesma foto pode ser usada por vários modelos);
     os IDs antigos vão para o relatório, para limpeza manual depois.

Uso (na pasta Back, com o mesmo .env do buscar_e_subir.py):
  python corrigir_imagens_rodada3_garmin.py --dry-run   # só pesquisa e mostra o que trocaria
  python corrigir_imagens_rodada3_garmin.py             # faz a correção de verdade

NÃO rode junto com o buscar_e_subir.py — os dois usam o mesmo Mongo, Drive
e pasta temporária, e o DuckDuckGo bloqueia por rate-limit. Rode um por vez.

Pré-requisitos: pip install ddgs pymongo google-api-python-client google-auth python-dotenv requests
"""
import argparse
import json
import os
import random
import re
import sys
import time
import unicodedata
import requests
from pathlib import Path
from pymongo import MongoClient
from googleapiclient.discovery import build
from googleapiclient.http import MediaFileUpload
from google.oauth2.credentials import Credentials
from google.auth.transport.requests import Request
from dotenv import load_dotenv

try:
    from ddgs import DDGS
except ImportError:
    from duckduckgo_search import DDGS  # fallback p/ compatibilidade


# ==================================================
# ALVOS — produtos com imagem errada confirmada ao vivo em 09/12/2026
# nome: nome de exibição (para as buscas)
# aliases: nomes como aparecem no banco (admin) — ex.: "S11" em vez de "Series 11"
# tokens: o que PRECISA aparecer no título/origem do resultado (um deles basta)
# excluir: palavras que desqualificam um documento do banco com mesmo prefixo
#          (ex.: "iPhone 17" não pode casar com "iPhone 17 Air")
# tipo: palavra que desambigua a busca (ex.: Magic Mouse -> mouse, não o jogo)
# ==================================================
ALVOS = [
    {"nome": 'Approach J1', "aliases": ['Garmin Approach J1'], "tokens": ['garmin approach j1'], "excluir": [], "tipo": 'gps golfe', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'CIRQA Smart Band', "aliases": ['Garmin CIRQA Smart Band'], "tokens": ['garmin cirqa smart band'], "excluir": [], "tipo": 'smartwatch', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Edge 1050', "aliases": ['Garmin Edge 1050'], "tokens": ['garmin edge 1050'], "excluir": [], "tipo": 'ciclocomputador', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Edge 540 GPS Bike Computer', "aliases": ['Garmin Edge 540 GPS Bike Computer'], "tokens": ['garmin edge 540 gps bike computer'], "excluir": [], "tipo": 'ciclocomputador', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Edge 850', "aliases": ['Garmin Edge 850'], "tokens": ['garmin edge 850'], "excluir": [], "tipo": 'ciclocomputador', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Fenix 8 Amoled', "aliases": ['Garmin Fenix 8 Amoled'], "tokens": ['garmin fenix 8 amoled'], "excluir": ['sapphire'], "tipo": 'smartwatch', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Fenix 8 Amoled Sapphire', "aliases": ['Garmin Fenix 8 Amoled Sapphire'], "tokens": ['garmin fenix 8 amoled sapphire'], "excluir": [], "tipo": 'smartwatch', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Fenix 8 Solar Sapphire', "aliases": ['Garmin Fenix 8 Solar Sapphire'], "tokens": ['garmin fenix 8 solar sapphire'], "excluir": [], "tipo": 'smartwatch', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Fenix 9 AMOLED Sapphire Titanium', "aliases": ['Garmin Fenix 9 AMOLED Sapphire Titanium'], "tokens": ['garmin fenix 9 amoled sapphire titanium'], "excluir": [], "tipo": 'smartwatch', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Fenix 9 Pro Solar', "aliases": ['GARMIN Fenix 9 Pro Solar'], "tokens": ['garmin fenix 9 pro solar'], "excluir": [], "tipo": 'smartwatch', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Forerunner 265', "aliases": ['Garmin Forerunner 265'], "tokens": ['garmin forerunner 265'], "excluir": [], "tipo": 'smartwatch', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Forerunner 265S', "aliases": ['Garmin Forerunner 265S'], "tokens": ['garmin forerunner 265s'], "excluir": [], "tipo": 'smartwatch', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Forerunner 55', "aliases": ['Garmin Forerunner 55'], "tokens": ['garmin forerunner 55'], "excluir": [], "tipo": 'smartwatch', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Forerunner 70', "aliases": ['Garmin Forerunner 70'], "tokens": ['garmin forerunner 70'], "excluir": [], "tipo": 'smartwatch', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'FR 570', "aliases": ['Garmin FR 570'], "tokens": ['garmin fr 570'], "excluir": [], "tipo": 'smartwatch', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'GPS Alpha 300', "aliases": ['Garmin GPS Alpha 300'], "tokens": ['garmin gps alpha 300'], "excluir": [], "tipo": 'gps', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'GPS Edge 840', "aliases": ['Garmin GPS Edge 840'], "tokens": ['garmin gps edge 840'], "excluir": ['solar'], "tipo": 'ciclocomputador', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'GPS Edge 840 Solar', "aliases": ['Garmin GPS Edge 840 Solar'], "tokens": ['garmin gps edge 840 solar'], "excluir": [], "tipo": 'ciclocomputador', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'GPS Etrex 22X', "aliases": ['Garmin GPS Etrex 22X'], "tokens": ['garmin gps etrex 22x'], "excluir": [], "tipo": 'gps', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Gps Etrex Solar', "aliases": ['Gps Garmin Etrex Solar'], "tokens": ['garmin gps etrex solar'], "excluir": [], "tipo": 'gps', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'GPS MAP 66i', "aliases": ['Garmin GPS MAP 66i'], "tokens": ['garmin gps map 66i'], "excluir": [], "tipo": 'gps', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'GPS Striker Vivid 7cv GT20', "aliases": ['Garmin GPS Striker Vivid 7cv GT20'], "tokens": ['garmin gps striker vivid 7cv gt20'], "excluir": [], "tipo": 'gps', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'HRM 200', "aliases": ['Garmin HRM 200'], "tokens": ['garmin hrm 200'], "excluir": [], "tipo": 'sensor frequencia cardiaca', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'HRM 600', "aliases": ['Garmin HRM 600'], "tokens": ['garmin hrm 600'], "excluir": [], "tipo": 'sensor frequencia cardiaca', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Instinct 2 Solar', "aliases": ['Garmin Instinct 2 Solar'], "tokens": ['garmin instinct 2 solar'], "excluir": [], "tipo": 'smartwatch', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Instinct 2X Solar', "aliases": ['Garmin Instinct 2X Solar'], "tokens": ['garmin instinct 2x solar'], "excluir": [], "tipo": 'smartwatch', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Instinct 3 Amoled', "aliases": ['Garmin Instinct 3 Amoled'], "tokens": ['garmin instinct 3 amoled'], "excluir": ['tactical'], "tipo": 'smartwatch', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Instinct 3 AMOLED Tactical', "aliases": ['Garmin Instinct 3 AMOLED Tactical'], "tokens": ['garmin instinct 3 amoled tactical'], "excluir": [], "tipo": 'smartwatch', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Instinct 3 Solar', "aliases": ['Garmin Instinct 3 Solar'], "tokens": ['garmin instinct 3 solar'], "excluir": ['tactical'], "tipo": 'smartwatch', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Instinct 3 Solar Tactical', "aliases": ['Garmin Instinct 3 Solar Tactical'], "tokens": ['garmin instinct 3 solar tactical'], "excluir": [], "tipo": 'smartwatch', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Instinct E', "aliases": ['Garmin Instinct E'], "tokens": ['garmin instinct e'], "excluir": [], "tipo": 'smartwatch', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Lily 2', "aliases": ['Garmin Lily 2'], "tokens": ['garmin lily 2'], "excluir": ['classic'], "tipo": 'smartwatch', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Lily 2 Classic', "aliases": ['Garmin Lily 2 Classic'], "tokens": ['garmin lily 2 classic'], "excluir": [], "tipo": 'smartwatch', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Monitor de Sono', "aliases": ['Garmin Monitor de Sono'], "tokens": ['garmin monitor de sono'], "excluir": [], "tipo": 'monitor sono', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Relógio Venu Sq 2', "aliases": ['Garmin Relógio Venu Sq 2'], "tokens": ['garmin relogio venu sq 2'], "excluir": [], "tipo": 'smartwatch', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Sonar Striker Cast', "aliases": ['Sonar Striker Cast Garmin'], "tokens": ['garmin sonar striker cast'], "excluir": [], "tipo": 'gps', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Varia RTL515', "aliases": ['Garmin Varia RTL515'], "tokens": ['garmin varia rtl515'], "excluir": [], "tipo": 'radar bicicleta', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Venu 3', "aliases": ['Garmin Venu 3'], "tokens": ['garmin venu 3'], "excluir": [], "tipo": 'smartwatch', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Venu 3s', "aliases": ['Garmin Venu 3s'], "tokens": ['garmin venu 3s'], "excluir": [], "tipo": 'smartwatch', "marca": 'Garmin', "site_oficial": 'garmin.com'},
    {"nome": 'Venu 4', "aliases": ['Garmin Venu 4'], "tokens": ['garmin venu 4'], "excluir": [], "tipo": 'smartwatch', "marca": 'Garmin', "site_oficial": 'garmin.com'},
]

# Termos que denunciam resultado errado — se aparecer no título/origem, descarta.
BLOCKLIST = [
    "magic the gathering", "magic: the gathering", "mtg",
    "air fryer", "recipe", "receita", "frango", "crispy",
    "confraternização", "confraternizacao", "convite",
    "workshop", "agenda", "lean inception",
    "ferragem", "fita isolante", "parafuso", "bucha",
    "settings", "configurações", "configuracoes",
    "mapa antigo", "mapa", "the gathering",
    # rodada 2: o que vazou no filtro da rodada 1
    "gamer", "rgb", "mecânico", "mecanico",
    "diagrama", "layout de teclado", "teclas de função", "teclas de funcao",
    "keyboard layout",
]

# ==================================================
# CONFIGURAÇÕES (mesmo .env do buscar_e_subir.py)
# ==================================================
PASTA_SCRIPT = Path(__file__).parent
PASTA_RAIZ = PASTA_SCRIPT.parent if PASTA_SCRIPT.name.lower() == "back" else PASTA_SCRIPT

load_dotenv(PASTA_RAIZ / ".env")
load_dotenv(PASTA_SCRIPT / ".env")

PASTA_TEMP = PASTA_RAIZ / "temp-imagens"
PASTA_TEMP.mkdir(exist_ok=True)
RELATORIO = PASTA_SCRIPT / "relatorio-correcao-imagens-rodada3-garmin.json"

MONGODB_URI = os.getenv("MONGODB_URI")
GDRIVE_ROOT_ID = os.getenv("GDRIVE_ROOT_FOLDER_ID")
GOOGLE_REFRESH_TOKEN = os.getenv("GOOGLE_REFRESH_TOKEN", "").strip().strip('"').strip("'")
GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID", "")
GOOGLE_CLIENT_SECRET = os.getenv("GOOGLE_CLIENT_SECRET", "")


def normalizar(texto):
    """minúsculas, sem acento, só letras/números/espaços."""
    texto = unicodedata.normalize("NFD", str(texto or ""))
    texto = "".join(c for c in texto if unicodedata.category(c) != "Mn")
    texto = re.sub(r"[^a-z0-9]+", " ", texto.lower())
    return re.sub(r"\s+", " ", texto).strip()


def eh_drive(url):
    return "drive.google.com" in str(url or "")


def eh_cloudinary(url):
    return "cloudinary.com" in str(url or "")


# ==================================================
# CONEXÕES
# ==================================================
def conectar_mongo():
    if not MONGODB_URI:
        raise Exception("MONGODB_URI não encontrado no .env")
    cliente = MongoClient(MONGODB_URI)
    return cliente.get_database("catalogo")["produtos"]


def conectar_drive():
    if not GOOGLE_REFRESH_TOKEN:
        raise Exception("GOOGLE_REFRESH_TOKEN não encontrado no .env")
    if not GOOGLE_CLIENT_ID or not GOOGLE_CLIENT_SECRET:
        raise Exception("GOOGLE_CLIENT_ID ou GOOGLE_CLIENT_SECRET não encontrados no .env")
    creds = Credentials(
        token=None,
        refresh_token=GOOGLE_REFRESH_TOKEN,
        token_uri="https://oauth2.googleapis.com/token",
        client_id=GOOGLE_CLIENT_ID,
        client_secret=GOOGLE_CLIENT_SECRET,
        scopes=["https://www.googleapis.com/auth/drive"],
    )
    creds.refresh(Request())
    return build("drive", "v3", credentials=creds)


# ==================================================
# BUSCA COM FILTRO DE RELEVÂNCIA
# ==================================================
def _executar_ddgs_filtrado(ddgs, query, tokens, excluir=None, limite=8, tentativas=3):
    """Busca no DDG e devolve SÓ resultados que passam no filtro:
    - título ou origem contém um dos tokens do modelo; e
    - título/origem NÃO contém nenhum termo da BLOCKLIST.
    Retorna (resultados, rate_limitado)."""
    for tentativa in range(tentativas):
        try:
            resultados = ddgs.images(query, region="br-pt", safesearch="moderate", max_results=limite)
            bons = []
            for r in resultados:
                texto = normalizar(f"{r.get('title', '')} {r.get('url', '')} {r.get('source', '')}")
                palavras = set(texto.split())
                if not any(set(normalizar(t).split()) <= palavras for t in tokens):
                    continue
                titulo = normalizar(r.get("title", ""))
                if excluir and any(re.search(rf"\b{re.escape(normalizar(ex))}\b", titulo) for ex in excluir):
                    continue
                if any(normalizar(b) in texto for b in BLOCKLIST):
                    continue
                if r.get("image"):
                    bons.append({"image": r["image"], "title": r.get("title", ""), "source": r.get("url", "") or r.get("source", "")})
            return bons, False
        except Exception as e:
            msg = str(e)
            limitado = "ratelimit" in msg.lower() or "202" in msg
            print(f"     ⚠ Erro na consulta '{query}' (tentativa {tentativa + 1}/{tentativas}): {msg[:150]}")
            if tentativa < tentativas - 1:
                espera = 15 * (2 ** tentativa)
                print(f"     ⏳ Aguardando {espera}s antes de tentar de novo...")
                time.sleep(espera)
            elif limitado:
                return [], True
    return [], False


def gerar_estrategias_correcao(alvo):
    """Consultas restritas, na ordem: oficial -> varejo -> genérica com tipo.
    Nada de Pexels/banco de imagem genérico: foi assim que entrou lixo antes."""
    base = f"{alvo['marca']} {alvo['nome']}".strip()
    tipo = alvo["tipo"]
    site = alvo["site_oficial"]
    return [
        ("Site oficial", f"{base} site:{site}"),
        ("Amazon BR", f"{base} site:amazon.com.br"),
        ("Mercado Livre", f"{base} site:mercadolivre.com.br"),
        ("Magazine Luiza", f"{base} site:magazineluiza.com.br"),
        ("Busca com tipo", f"{base} {tipo}"),
    ]


# ==================================================
# BAIXAR IMAGEM + GOOGLE DRIVE (mesmo padrão do buscar_e_subir.py)
# ==================================================
def baixar_imagem(url, caminho_destino):
    try:
        headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
            "Referer": "https://duckduckgo.com/",
        }
        resp = requests.get(url, timeout=15, stream=True, headers=headers)
        if resp.status_code != 200:
            return False
        if "text/html" in resp.headers.get("Content-Type", "").lower():
            return False
        with open(caminho_destino, "wb") as f:
            for chunk in resp.iter_content(chunk_size=8192):
                f.write(chunk)
        if caminho_destino.stat().st_size < 5000:
            caminho_destino.unlink(missing_ok=True)
            return False
        return True
    except Exception:
        caminho_destino.unlink(missing_ok=True)
        return False


def encontrar_ou_criar_pasta(drive, nome_pasta):
    query = (
        f"'{GDRIVE_ROOT_ID}' in parents and "
        f"name = '{nome_pasta}' and "
        f"mimeType = 'application/vnd.google-apps.folder' and "
        f"trashed = false"
    )
    resp = drive.files().list(q=query, fields="files(id, name)").execute()
    arquivos = resp.get("files", [])
    if arquivos:
        return arquivos[0]["id"]
    print(f"   📁 Criando pasta no Drive: {nome_pasta}")
    meta = {"name": nome_pasta, "mimeType": "application/vnd.google-apps.folder", "parents": [GDRIVE_ROOT_ID]}
    pasta = drive.files().create(body=meta, fields="id").execute()
    return pasta["id"]


def enviar_e_publicar(drive, pasta_id, caminho_arquivo, nome_no_drive):
    ext = Path(nome_no_drive).suffix.lower()
    mime = {".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg"}.get(ext, "image/jpeg")
    media = MediaFileUpload(str(caminho_arquivo), mimetype=mime, resumable=True)
    arquivo = drive.files().create(
        body={"name": nome_no_drive, "parents": [pasta_id]}, media_body=media, fields="id"
    ).execute()
    drive.permissions().create(fileId=arquivo["id"], body={"role": "reader", "type": "anyone"}).execute()
    return f"https://drive.google.com/thumbnail?id={arquivo['id']}&sz=w1200"


# ==================================================
# ENCONTRAR O PRODUTO NO BANCO
# ==================================================
def casar_alvo(nome_banco, alvo):
    """True se o nome do banco corresponde ao alvo (alias com fronteira de
    palavra) e não contém nenhuma palavra da lista de exclusão."""
    nome = normalizar(nome_banco)
    if any(re.search(rf"\b{re.escape(normalizar(ex))}\b", nome) for ex in alvo["excluir"]):
        return False
    return any(re.search(rf"\b{re.escape(normalizar(a))}\b", nome) for a in alvo["aliases"])


def encontrar_produtos(produtos, alvo):
    """Devolve os documentos do banco que casam com o alvo."""
    todos = list(produtos.find({}, {"nome": 1, "marca": 1, "modelo": 1, "imagem": 1, "galeria": 1, "variants": 1}))
    return [p for p in todos if casar_alvo(f"{p.get('marca', '')} {p.get('nome', '')} {p.get('modelo', '')}", alvo)]


# ==================================================
# PROCESSO DE CORREÇÃO
# ==================================================
def processar_correcao(produtos, drive, ddgs, dry_run=False):
    relatorio = []
    total_ok = total_pulado = total_sem_banco = 0

    for idx, alvo in enumerate(ALVOS, 1):
        nome = alvo["nome"]
        print(f"\n[{idx}/{len(ALVOS)}] 📦 {alvo['marca']} {nome}")
        entrada = {"alvo": nome, "status": "", "docs_banco": [], "urls_antigas": [], "urls_novas": [], "fontes": []}

        docs = encontrar_produtos(produtos, alvo)
        if not docs:
            print("   ⚠ Nenhum documento encontrado no banco com esse nome — pulando")
            entrada["status"] = "sem_documento_no_banco"
            relatorio.append(entrada)
            total_sem_banco += 1
            continue
        # Retomada: pula docs cuja imagem+galeria+variantes já estão em Drive/Cloudinary
        def _ja_corrigido(doc):
            if not (eh_drive(doc.get("imagem")) or eh_cloudinary(doc.get("imagem"))):
                return False
            for u in (doc.get("galeria") or []):
                if u and not (eh_drive(u) or eh_cloudinary(u)):
                    return False
            for v in (doc.get("variants") or []):
                for u in (v.get("imagens") or []):
                    if u and not (eh_drive(u) or eh_cloudinary(u)):
                        return False
            return True

        docs = [d for d in docs if not _ja_corrigido(d)]
        if not docs:
            print("   ⏭ Imagem principal, galeria e variantes já em Drive/Cloudinary — já corrigido, pulando")
            entrada["status"] = "ja_corrigido"
            relatorio.append(entrada)
            total_pulado += 1
            continue
        entrada["docs_banco"] = [str(d.get("nome")) for d in docs]
        print(f"   🗄 Documentos no banco: {entrada['docs_banco']}")

        # 1. Buscar com filtro de relevância até juntar 3 imagens boas
        achados = []
        urls_vistas = set()
        pegou_ratelimit = False
        for fonte, query in gerar_estrategias_correcao(alvo):
            if len(achados) >= 3:
                break
            print(f"   🔎 Tentando [{fonte}]: {query}")
            resultados, limitado = _executar_ddgs_filtrado(ddgs, query, alvo["tokens"], alvo.get("excluir") or [], limite=8)
            pegou_ratelimit = pegou_ratelimit or limitado
            for r in resultados:
                if len(achados) >= 3:
                    break
                if r["image"] in urls_vistas:
                    continue
                urls_vistas.add(r["image"])
                achados.append(r)
                print(f"   ✅ Relevante: {r['title'][:80]} ({r['source'][:60]})")
            if len(achados) < 3:
                time.sleep(random.uniform(3, 6))

        if not achados:
            print("   ❌ Nenhum resultado relevante após todos os fallbacks — PULADO (imagem antiga mantida)")
            entrada["status"] = "pulado_sem_resultado_relevante"
            relatorio.append(entrada)
            total_pulado += 1
            if pegou_ratelimit:
                print("   ⏳ Rate-limit — aguardando 60s antes do próximo produto...\n")
                time.sleep(60)
            continue

        entrada["fontes"] = [{"titulo": a["title"], "origem": a["source"]} for a in achados]

        if dry_run:
            print(f"   🔍 DRY-RUN: trocaria por {len(achados)} imagem(ns), sem tocar no Drive/banco")
            entrada["status"] = "dry_run_ok"
            relatorio.append(entrada)
            total_ok += 1
            time.sleep(random.uniform(4, 8))
            continue

        # 2. Baixar e subir para o Drive (pasta do produto, como no script original)
        doc0 = docs[0]
        chave = str(doc0.get("chaveModelo") or "").strip() or re.sub(
            r"[^a-z0-9]+", "-", f"{doc0.get('marca', '')}-{doc0.get('nome', '')}".lower()
        ).strip("-")
        caminhos = []
        for i, a in enumerate(achados, 1):
            url = a["image"]
            ext = ".jpg"
            if "." in url.split("?")[0]:
                possivel = Path(url.split("?")[0]).suffix.lower()
                if possivel in [".jpg", ".jpeg", ".png", ".webp"]:
                    ext = possivel
            caminho = PASTA_TEMP / f"{chave}_fix_{i:02d}{ext}"
            if baixar_imagem(url, caminho):
                caminhos.append(caminho)
                print(f"   ✅ Baixada: {len(caminhos)}/{len(achados)}")

        if not caminhos:
            print("   ❌ Falha ao baixar as imagens — pulando\n")
            entrada["status"] = "pulado_falha_download"
            relatorio.append(entrada)
            total_pulado += 1
            continue

        try:
            pasta_id = encontrar_ou_criar_pasta(drive, chave)
        except Exception as e:
            print(f"   ❌ Erro no Drive: {e}\n")
            entrada["status"] = "pulado_erro_drive"
            relatorio.append(entrada)
            total_pulado += 1
            for c in caminhos:
                c.unlink(missing_ok=True)
            continue

        urls_novas = []
        for i, caminho in enumerate(caminhos, 1):
            try:
                urls_novas.append(enviar_e_publicar(drive, pasta_id, caminho, f"fix_{i:02d}{caminho.suffix}"))
            except Exception as e:
                print(f"   ⚠ Falha ao enviar {caminho.name}: {e}")
            finally:
                caminho.unlink(missing_ok=True)

        if not urls_novas:
            print("   ❌ Nenhuma imagem enviada — pulando\n")
            entrada["status"] = "pulado_falha_upload"
            relatorio.append(entrada)
            total_pulado += 1
            continue

        # 3. Substituir no banco — preservando URLs do Cloudinary
        for doc in docs:
            doc_atual = produtos.find_one({"_id": doc["_id"]})
            antigas = []
            if doc_atual.get("imagem"):
                antigas.append(doc_atual["imagem"])
            antigas += list(doc_atual.get("galeria") or [])
            for v in doc_atual.get("variants") or []:
                antigas += list(v.get("imagens") or [])
            entrada["urls_antigas"] = sorted(set(antigas))

            nova_imagem = doc_atual.get("imagem") if eh_cloudinary(doc_atual.get("imagem")) else urls_novas[0]
            galeria_antiga = doc_atual.get("galeria") or []
            galeria_nova = [u for u in galeria_antiga if eh_cloudinary(u)] + urls_novas
            galeria_nova = list(dict.fromkeys(galeria_nova))

            variants_novas = []
            for v in doc_atual.get("variants") or []:
                imgs = list(v.get("imagens") or [])
                if imgs and eh_cloudinary(imgs[0]):
                    variants_novas.append({**v, "imagens": imgs})
                else:
                    variants_novas.append({**v, "imagens": list(urls_novas)})

            produtos.update_one(
                {"_id": doc["_id"]},
                {"$set": {"imagem": nova_imagem, "galeria": galeria_nova, "variants": variants_novas}},
            )
            print(f"   💾 Banco atualizado: {doc_atual.get('nome')} ✅")

        entrada["urls_novas"] = urls_novas
        entrada["status"] = "corrigido"
        relatorio.append(entrada)
        total_ok += 1
        time.sleep(random.uniform(4, 8))

    RELATORIO.write_text(json.dumps(relatorio, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"\n📄 Relatório salvo em: {RELATORIO}")
    return total_ok, total_pulado, total_sem_banco


def main():
    parser = argparse.ArgumentParser(description="Corrige imagens trocadas no catálogo PlaceTech.")
    parser.add_argument("--dry-run", action="store_true", help="Só pesquisa e mostra o que trocaria, sem tocar no Drive/banco.")
    args = parser.parse_args()

    print("=" * 60)
    print("🔧 RODADA 3 — GARMIN — IMAGENS MORTAS (SUPABASE/IFONTE)" + (" (DRY-RUN)" if args.dry_run else ""))
    print(f"Alvos: {len(ALVOS)} produtos")
    print("=" * 60)

    produtos = conectar_mongo()
    drive = None if args.dry_run else conectar_drive()

    with DDGS() as ddgs:
        total_ok, total_pulado, total_sem_banco = processar_correcao(produtos, drive, ddgs, dry_run=args.dry_run)

    print("=" * 60)
    print("✅ CONCLUÍDO!")
    print(f"   Corrigidos (ou ok no dry-run): {total_ok}")
    print(f"   Pulados: {total_pulado}")
    print(f"   Sem documento no banco: {total_sem_banco}")
    print("=" * 60)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\n⏹ Interrompido pelo usuário")
    except Exception as e:
        print(f"\n❌ Erro fatal: {e}")
        import traceback
        traceback.print_exc()
