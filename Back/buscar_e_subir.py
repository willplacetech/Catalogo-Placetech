import os
import random
import re
import time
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
# CONFIGURAÇÕES
# ==================================================
PASTA_SCRIPT = Path(__file__).parent
PASTA_RAIZ = PASTA_SCRIPT.parent if PASTA_SCRIPT.name.lower() == "back" else PASTA_SCRIPT

# Tenta carregar .env da raiz e também da pasta do script
load_dotenv(PASTA_RAIZ / ".env")
load_dotenv(PASTA_SCRIPT / ".env")

PASTA_TEMP = PASTA_RAIZ / "temp-imagens"
PASTA_TEMP.mkdir(exist_ok=True)

META_FOTOS = 3

MONGODB_URI = os.getenv("MONGODB_URI")
GDRIVE_ROOT_ID = os.getenv("GDRIVE_ROOT_FOLDER_ID")
GOOGLE_REFRESH_TOKEN = os.getenv("GOOGLE_REFRESH_TOKEN", "").strip().strip('"').strip("'")
GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID", "")
GOOGLE_CLIENT_SECRET = os.getenv("GOOGLE_CLIENT_SECRET", "")

CORRECOES_MARCA = {
    "garmim": "garmin",
    "garminn": "garmin",
}


# ==================================================
# CONEXÕES
# ==================================================
def conectar_mongo():
    if not MONGODB_URI:
        raise Exception("MONGODB_URI não encontrado no .env")

    cliente = MongoClient(MONGODB_URI)

    # → Ajuste estes dois nomes se necessário
    db = cliente.get_database("catalogo")
    colecao = db["produtos"]

    return colecao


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
        scopes=["https://www.googleapis.com/auth/drive"]
    )
    creds.refresh(Request())
    return build("drive", "v3", credentials=creds)


# ==================================================
# VERIFICAÇÃO DE FOTOS CADASTRADAS (META = 3)
# ==================================================
def _extrair_fotos_validas(doc):
    """Retorna lista ordenada e sem duplicatas das URLs de fotos já cadastradas."""
    fotos = []
    vistas = set()

    galeria = doc.get("galeria")
    if isinstance(galeria, list):
        for item in galeria:
            if isinstance(item, str):
                url = item.strip()
                if url and url not in vistas:
                    vistas.add(url)
                    fotos.append(url)

    imagem = doc.get("imagem")
    if isinstance(imagem, str):
        url = imagem.strip()
        if url and url not in vistas:
            vistas.add(url)
            fotos.insert(0, url)

    return fotos


def _contar_fotos_cadastradas(doc):
    """Retorna quantas fotos válidas já existem cadastradas no produto."""
    return len(_extrair_fotos_validas(doc))


def _ja_tem_3_fotos(doc):
    """Confirma se o produto já tem pelo menos 3 fotos cadastradas."""
    return _contar_fotos_cadastradas(doc) >= META_FOTOS


def _sanitizar_slug(texto, fallback="produto"):
    """Remove caracteres proibidos no Windows (<>:\"/\\|?*) e padroniza o slug."""
    limpo = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "-", str(texto or "").strip())
    slug = re.sub(r"[^a-z0-9]+", "-", limpo.lower()).strip("-")
    slug = re.sub(r"-{2,}", "-", slug)
    return slug or fallback


# ==================================================
# BUSCAR IMAGENS COM FALLBACKS
# ==================================================
def normalizar_marca(marca, nome=""):
    limpa = re.sub(r"\s+", " ", (marca or "").strip())
    chave = limpa.lower()
    if chave in CORRECOES_MARCA:
        return CORRECOES_MARCA[chave]

    if not limpa and nome:
        nome_lower = nome.lower()
        if "garmin" in nome_lower or "garmim" in nome_lower:
            return "Garmin"

    return limpa


def _executar_ddgs(ddgs, query, limite=8, tentativas=3):
    """Executa uma query única no DuckDuckGo, com retry e
    backoff quando o DDG responde rate-limit (202).

    Retorna (urls, rate_limitado): urls é a lista de links
    de imagem; rate_limitado é True se o DDG bloqueou a
    consulta mesmo após todas as tentativas.
    """
    for tentativa in range(tentativas):
        try:
            resultados = ddgs.images(
                query,
                region="br-pt",
                safesearch="moderate",
                max_results=limite
            )
            return [r["image"] for r in resultados if r.get("image")], False
        except Exception as e:
            msg = str(e)
            limitado = "ratelimit" in msg.lower() or "202" in msg
            print(f"     ⚠ Erro na consulta '{query}' (tentativa {tentativa + 1}/{tentativas}): {msg[:150]}")
            if tentativa < tentativas - 1:
                espera = 15 * (2 ** tentativa)  # 15s, 30s, 60s
                print(f"     ⏳ Aguardando {espera}s antes de tentar de novo...")
                time.sleep(espera)
            elif limitado:
                return [], True
    return [], False


def gerar_estrategias_busca(marca, nome):
    """
    Retorna a lista ordenada de fallbacks, priorizando sites oficiais
    quando a marca for Garmin (ou variações como 'garmim').
    """
    marca_corrigida = normalizar_marca(marca, nome)
    base = f"{marca_corrigida} {nome}".strip()
    estrategias = []

    if marca_corrigida.lower() == "garmin":
        estrategias.extend([
            ("Garmin Brasil (Oficial)", f"{nome} site:garmin.com.br"),
            ("Garmin Brasil Store", f"{nome} site:garminbrasil.com.br"),
            ("Garmin Global (Oficial)", f"{nome} site:garmin.com"),
            ("Busca Oficial Garmin", f"{base} official product"),
        ])
    else:
        estrategias.append(("Busca Oficial", f"{base} produto oficial"))

    estrategias.extend([
        ("Mercado Livre", f"{base} site:mercadolivre.com.br"),
        ("Magazine Luiza", f"{base} site:magazineluiza.com.br"),
        ("Amazon BR", f"{base} site:amazon.com.br"),
        ("Kabum / Varejo", f"{base} site:kabum.com.br OR site:americanas.com.br"),
        ("Pexels (Genérico)", f"{nome} site:pexels.com"),
    ])

    return estrategias


# ==================================================
# BAIXAR IMAGEM
# ==================================================
def baixar_imagem(url, caminho_destino):
    try:
        headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
            "Referer": "https://duckduckgo.com/"
        }
        resp = requests.get(url, timeout=15, stream=True, headers=headers)
        if resp.status_code != 200:
            return False

        content_type = resp.headers.get("Content-Type", "").lower()
        if "text/html" in content_type:
            return False

        with open(caminho_destino, "wb") as f:
            for chunk in resp.iter_content(chunk_size=8192):
                f.write(chunk)

        if caminho_destino.stat().st_size < 5000:
            caminho_destino.unlink(missing_ok=True)
            return False

        return True
    except Exception:
        try:
            caminho_destino.unlink(missing_ok=True)
        except OSError:
            pass
        return False


# ==================================================
# GOOGLE DRIVE
# ==================================================
def encontrar_ou_criar_pasta(drive, nome_pasta):
    """Procura a pasta. Se não existir, cria."""
    pasta_segura = _sanitizar_slug(nome_pasta, fallback="pasta-produto")
    query = (
        f"'{GDRIVE_ROOT_ID}' in parents and "
        f"name = '{pasta_segura}' and "
        f"mimeType = 'application/vnd.google-apps.folder' and "
        f"trashed = false"
    )
    resp = drive.files().list(q=query, fields="files(id, name)").execute()
    arquivos = resp.get("files", [])

    if arquivos:
        return arquivos[0]["id"]

    print(f"   📁 Criando pasta no Drive: {pasta_segura}")
    meta = {
        "name": pasta_segura,
        "mimeType": "application/vnd.google-apps.folder",
        "parents": [GDRIVE_ROOT_ID]
    }
    pasta = drive.files().create(body=meta, fields="id").execute()
    return pasta["id"]


def enviar_e_publicar(drive, pasta_id, caminho_arquivo, nome_no_drive):
    ext = Path(nome_no_drive).suffix.lower()
    mime = {
        ".png": "image/png",
        ".webp": "image/webp",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg"
    }.get(ext, "image/jpeg")

    media = MediaFileUpload(str(caminho_arquivo), mimetype=mime, resumable=True)
    arquivo = drive.files().create(
        body={"name": nome_no_drive, "parents": [pasta_id]},
        media_body=media,
        fields="id"
    ).execute()

    drive.permissions().create(
        fileId=arquivo["id"],
        body={"role": "reader", "type": "anyone"}
    ).execute()

    return f"https://drive.google.com/thumbnail?id={arquivo['id']}&sz=w1200"


# ==================================================
# PROCESSO PRINCIPAL
# ==================================================
def processar_produtos(produtos, drive, ddgs):
    total_docs = produtos.count_documents({})
    print(f"Total de documentos: {total_docs}")

    if total_docs == 0:
        print("\n⚠️  A coleção está vazia ou o nome do banco/coleção está errado.")
        return 0, 0

    todos_docs = list(produtos.find({}))
    ja_completos = sum(1 for doc in todos_docs if _ja_tem_3_fotos(doc))
    pendentes = [doc for doc in todos_docs if not _ja_tem_3_fotos(doc)]

    print(f"\n📊 Total de produtos: {total_docs}")
    print(f"✅ Produtos que já têm 3 fotos cadastradas: {ja_completos}")
    print(f"⏳ Produtos com menos de 3 fotos: {len(pendentes)}\n")

    if len(pendentes) == 0 and total_docs > 0:
        exemplo = todos_docs[0]
        print("🔎 Exemplo de documento no banco:", {
            "_id": exemplo.get("_id"),
            "total_fotos": _contar_fotos_cadastradas(exemplo),
            "imagem": exemplo.get("imagem"),
            "galeria": exemplo.get("galeria"),
            "marca": exemplo.get("marca"),
            "nome": exemplo.get("nome")
        })
        return 0, 0

    total_ok = 0
    total_erro = 0

    for idx, prod in enumerate(pendentes, 1):
        try:
            fotos_atuais = _extrair_fotos_validas(prod)
            qtd_atual = len(fotos_atuais)
            faltam = max(0, META_FOTOS - qtd_atual)

            if faltam == 0:
                continue

            marca_original = str(prod.get("marca") or "").strip()
            marca = normalizar_marca(marca_original, str(prod.get("nome") or ""))
            nome = str(prod.get("nome") or "").strip()
            chave_bruta = str(prod.get("chaveModelo") or "").strip()
            chave = _sanitizar_slug(chave_bruta or f"{marca}-{nome}")

            label_marca = f"{marca} (corrigido de '{marca_original}')" if marca != marca_original else marca
            print(f"[{idx}/{len(pendentes)}] 📦 {label_marca} {nome} — fotos atuais: {qtd_atual}/{META_FOTOS} (buscando +{faltam})")

            caminhos = []
            urls_testadas = set()
            estrategias = gerar_estrategias_busca(marca, nome)
            pegou_ratelimit = False

            for fonte, query in estrategias:
                if len(caminhos) >= faltam:
                    break

                print(f"   🔎 Tentando [{fonte}]: {query}")
                urls, limitado = _executar_ddgs(ddgs, query, limite=8)
                pegou_ratelimit = pegou_ratelimit or limitado

                if not urls:
                    time.sleep(random.uniform(3, 6))
                    continue

                for url in urls:
                    if len(caminhos) >= faltam:
                        break
                    if url in urls_testadas:
                        continue
                    urls_testadas.add(url)

                    ext = ".jpg"
                    if "." in url.split("?")[0]:
                        possivel = Path(url.split("?")[0]).suffix.lower()
                        if possivel in [".jpg", ".jpeg", ".png", ".webp"]:
                            ext = possivel

                    indice_img = qtd_atual + len(caminhos) + 1
                    caminho = PASTA_TEMP / f"{chave}_{indice_img:02d}{ext}"

                    if baixar_imagem(url, caminho):
                        caminhos.append((caminho, f"{indice_img:02d}{ext}"))
                        print(f"   ✅ Baixada ({fonte}): +{len(caminhos)}/{faltam} (total: {qtd_atual + len(caminhos)}/{META_FOTOS})")

                if len(caminhos) < faltam:
                    time.sleep(random.uniform(3, 6))

            if not caminhos:
                print("   ❌ Nenhuma foto nova baixada após todos os fallbacks — pulando\n")
                total_erro += 1
                if pegou_ratelimit:
                    print("   ⏳ Rate-limit do DuckDuckGo — aguardando 60s antes do próximo produto...\n")
                    time.sleep(60)
                else:
                    time.sleep(2)
                continue

            try:
                pasta_id = encontrar_ou_criar_pasta(drive, chave)
            except Exception as e:
                print(f"   ❌ Erro ao criar/encontrar pasta no Drive: {e}\n")
                total_erro += 1
                for caminho, _ in caminhos:
                    try:
                        caminho.unlink(missing_ok=True)
                    except OSError:
                        pass
                continue

            novas_urls = []
            for caminho, nome_arq in caminhos:
                try:
                    link = enviar_e_publicar(drive, pasta_id, caminho, nome_arq)
                    novas_urls.append(link)
                except Exception as e:
                    print(f"   ⚠ Falha ao enviar {nome_arq}: {e}")
                finally:
                    try:
                        caminho.unlink(missing_ok=True)
                    except OSError:
                        pass

            if not novas_urls:
                print("   ❌ Nenhuma foto nova foi enviada com sucesso — pulando\n")
                total_erro += 1
                continue

            galeria_atualizada = (fotos_atuais + novas_urls)[:META_FOTOS]
            imagem_principal = str(prod.get("imagem") or "").strip() or galeria_atualizada[0]

            produtos.update_one(
                {"_id": prod["_id"]},
                {"$set": {
                    "imagem": imagem_principal,
                    "galeria": galeria_atualizada
                }}
            )

            print(f"   💾 Banco atualizado — agora com {len(galeria_atualizada)}/{META_FOTOS} fotos ✅\n")
            total_ok += 1
            time.sleep(random.uniform(4, 8))
        except Exception as e:
            print(f"   ❌ Erro inesperado no produto [{idx}]: {e}\n")
            total_erro += 1
            continue

    return total_ok, total_erro


def main():
    print("=" * 60)
    print("🚀 INICIANDO PROCESSO AUTOMÁTICO COM FALLBACKS")
    print("=" * 60)

    print(f"Pasta raiz: {PASTA_RAIZ}")
    print(f"GOOGLE_REFRESH_TOKEN encontrado: {bool(GOOGLE_REFRESH_TOKEN)}")

    produtos = conectar_mongo()
    drive = conectar_drive()

    print(f"\nBanco: {produtos.database.name}")
    print(f"Coleção: {produtos.name}")

    with DDGS() as ddgs:
        total_ok, total_erro = processar_produtos(produtos, drive, ddgs)

    produtos.update_one(
        {},
        {"$set": {"ultimaExecucao": time.time()}},
        upsert=False
    )

    print("=" * 60)
    print("✅ CONCLUÍDO!")
    print(f"   Sucesso: {total_ok} produtos")
    print(f"   Erros/Pulos: {total_erro} produtos")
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