"""corrigir_imagens.py — corrige as imagens TROCadas no catálogo PlaceTech.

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
  python corrigir_imagens.py --dry-run   # só pesquisa e mostra o que trocaria
  python corrigir_imagens.py             # faz a correção de verdade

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
    # Carrossel (10 erradas) + grade — iPhones com foto de Pro no modelo errado
    {"nome": "iPhone 17E", "aliases": ["iphone 17e"], "tokens": ["17e"], "excluir": ["pro", "air", "plus", "max"], "tipo": "smartphone", "marca": "Apple", "site_oficial": "apple.com"},
    {"nome": "iPhone 15", "aliases": ["iphone 15"], "tokens": ["iphone 15"], "excluir": ["pro", "plus", "max", "mini"], "tipo": "smartphone", "marca": "Apple", "site_oficial": "apple.com"},
    {"nome": "iPhone 16 Plus", "aliases": ["iphone 16 plus"], "tokens": ["16 plus"], "excluir": ["pro", "max"], "tipo": "smartphone", "marca": "Apple", "site_oficial": "apple.com"},
    {"nome": "iPhone 17", "aliases": ["iphone 17"], "tokens": ["iphone 17"], "excluir": ["pro", "air", "plus", "max", "17e", "mini"], "tipo": "smartphone", "marca": "Apple", "site_oficial": "apple.com"},
    {"nome": "iPhone 17 Air", "aliases": ["iphone 17 air"], "tokens": ["17 air"], "excluir": ["pro", "plus", "max"], "tipo": "smartphone", "marca": "Apple", "site_oficial": "apple.com"},
    # Apple Watch com logo da Apple / imagem errada
    {"nome": "Apple Watch SE 3", "aliases": ["apple watch se 3"], "tokens": ["se 3"], "excluir": ["se 2", "ultra", "series"], "tipo": "smartwatch", "marca": "Apple", "site_oficial": "apple.com"},
    {"nome": "Apple Watch SE 2", "aliases": ["apple watch se 2"], "tokens": ["se 2"], "excluir": ["se 3", "ultra", "series"], "tipo": "smartwatch", "marca": "Apple", "site_oficial": "apple.com"},
    {"nome": "Apple Watch Series 11", "aliases": ["apple watch series 11", "apple watch s11"], "tokens": ["series 11", "s11"], "excluir": ["se", "ultra"], "tipo": "smartwatch", "marca": "Apple", "site_oficial": "apple.com"},
    {"nome": "Apple Watch Series 9", "aliases": ["apple watch series 9", "apple watch s9"], "tokens": ["series 9", "s9"], "excluir": ["se", "ultra"], "tipo": "smartwatch", "marca": "Apple", "site_oficial": "apple.com"},
    {"nome": "Apple Watch Ultra 3", "aliases": ["apple watch ultra 3"], "tokens": ["ultra 3"], "excluir": ["se", "series"], "tipo": "smartwatch", "marca": "Apple", "site_oficial": "apple.com"},
    # Acessórios Apple com imagem errada (Magic: The Gathering, logo, estojo errado)
    {"nome": "Apple Pencil", "aliases": ["apple pencil"], "tokens": ["apple pencil"], "excluir": [], "tipo": "pencil caneta", "marca": "Apple", "site_oficial": "apple.com"},
    {"nome": "Magic Mouse 2", "aliases": ["magic mouse 2"], "tokens": ["magic mouse 2", "magic mouse"], "excluir": ["trackpad", "keyboard", "teclado"], "tipo": "mouse", "marca": "Apple", "site_oficial": "apple.com"},
    {"nome": "Magic Mouse 3", "aliases": ["magic mouse 3"], "tokens": ["magic mouse 3", "magic mouse"], "excluir": ["trackpad", "keyboard", "teclado"], "tipo": "mouse", "marca": "Apple", "site_oficial": "apple.com"},
    {"nome": "Magic Trackpad", "aliases": ["magic trackpad"], "tokens": ["magic trackpad"], "excluir": ["mouse", "keyboard", "teclado"], "tipo": "trackpad", "marca": "Apple", "site_oficial": "apple.com"},
    {"nome": "Magic Keyboard", "aliases": ["magic keyboard"], "tokens": ["magic keyboard"], "excluir": ["mouse", "trackpad"], "tipo": "teclado", "marca": "Apple", "site_oficial": "apple.com"},
    {"nome": "AirPods Max", "aliases": ["airpods max"], "tokens": ["airpods max"], "excluir": ["pro", "case", "estojo"], "tipo": "fone headphone", "marca": "Apple", "site_oficial": "apple.com"},
    # Mac mini com foto de homem / mapa antigo
    {"nome": "Mac mini M2", "aliases": ["mac mini m2"], "tokens": ["mac mini m2"], "excluir": ["m4"], "tipo": "computador mini pc", "marca": "Apple", "site_oficial": "apple.com"},
    {"nome": "Mac mini M4", "aliases": ["mac mini m4"], "tokens": ["mac mini m4"], "excluir": ["m2"], "tipo": "computador mini pc", "marca": "Apple", "site_oficial": "apple.com"},
    # Garmin com conteúdo alheio (ferragens, comida, agenda, print de Settings, convite)
    {"nome": "Garmin Forerunner 970", "aliases": ["forerunner 970"], "tokens": ["forerunner 970", "970"], "excluir": [], "tipo": "smartwatch relógio corrida", "marca": "Garmin", "site_oficial": "garmin.com"},
    {"nome": "Garmin Forerunner 965", "aliases": ["forerunner 965"], "tokens": ["forerunner 965", "965"], "excluir": [], "tipo": "smartwatch relógio corrida", "marca": "Garmin", "site_oficial": "garmin.com"},
    {"nome": "Garmin Forerunner 165", "aliases": ["forerunner 165"], "tokens": ["forerunner 165", "165"], "excluir": [], "tipo": "smartwatch relógio corrida", "marca": "Garmin", "site_oficial": "garmin.com"},
    {"nome": "Garmin Forerunner 170", "aliases": ["forerunner 170"], "tokens": ["forerunner 170", "170"], "excluir": [], "tipo": "smartwatch relógio corrida", "marca": "Garmin", "site_oficial": "garmin.com"},
    {"nome": "Garmin Forerunner 570", "aliases": ["forerunner 570"], "tokens": ["forerunner 570", "570"], "excluir": [], "tipo": "smartwatch relógio corrida", "marca": "Garmin", "site_oficial": "garmin.com"},
    {"nome": "Garmin Vivoactive 5", "aliases": ["vivoactive 5"], "tokens": ["vivoactive 5"], "excluir": [], "tipo": "smartwatch relógio", "marca": "Garmin", "site_oficial": "garmin.com"},
    {"nome": "Garmin Vivoactive 6", "aliases": ["vivoactive 6"], "tokens": ["vivoactive 6"], "excluir": [], "tipo": "smartwatch relógio", "marca": "Garmin", "site_oficial": "garmin.com"},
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
RELATORIO = PASTA_SCRIPT / "relatorio-correcao-imagens.json"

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
def _executar_ddgs_filtrado(ddgs, query, tokens, limite=8, tentativas=3):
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
                if not any(normalizar(t) in texto for t in tokens):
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
    todos = list(produtos.find({}, {"nome": 1, "marca": 1, "modelo": 1}))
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
            resultados, limitado = _executar_ddgs_filtrado(ddgs, query, alvo["tokens"], limite=8)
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
    print("🔧 CORREÇÃO DE IMAGENS TROCADAS" + (" (DRY-RUN)" if args.dry_run else ""))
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
