import os
import time
import logging
import requests
import cloudinary
import cloudinary.uploader
from pymongo import MongoClient
from dotenv import load_dotenv
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent
PROJECT_ROOT = ROOT.parent
BACK_ENV = PROJECT_ROOT / "Back" / ".env"
load_dotenv(BACK_ENV if BACK_ENV.exists() else PROJECT_ROOT / ".env")

logger = logging.getLogger(__name__)

MONGODB_URI = os.getenv("MONGODB_URI")
MONGODB_DB = "catalogo"
MONGODB_COLLECTION = "produtos"
IMAGENS_POR_PRODUTO = 5
DELAY_ENTRE_PRODUTOS = 1

STATUS = ['pendente', 'em_avaliacao', 'aprovado', 'rejeitado', 'concluido']

def validar_credenciais():
    if not MONGODB_URI:
        raise RuntimeError("Configure MONGODB_URI no Back/.env.")
    if not os.getenv("SERPAPI_KEY"):
        raise RuntimeError("Configure SERPAPI_KEY no Back/.env ou no .env da raiz.")
    if not all(os.getenv(chave) for chave in ("CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET")):
        raise RuntimeError("Configure as credenciais do Cloudinary no Back/.env.")

def conectar_e_obter_produtos():
    print("Conectando ao MongoDB...")
    client = MongoClient(MONGODB_URI)
    collection = client[MONGODB_DB][MONGODB_COLLECTION]
    print(f"Base/coleção usadas pelo site: {MONGODB_DB}.{MONGODB_COLLECTION}")
    produtos = list(collection.find(
        {},
        {"_id": 1, "nome": 1, "imagem": 1, "galeria": 1,
         "variants._id": 1, "variantes.cor": 1, "variantes.capacidade": 1,
         "variantes.nomeLegado": 1, "variantes.imagens": 1}
    ))
    total = len(produtos)
    print(f"Encontrados {total} produtos.\n")
    return collection, produtos

def limpar_nome(nome: str) -> str:
    invalidos = r'<>:"/\|?*'
    for char in invalidos:
        nome = nome.replace(char, "")
    return nome.strip()[:60]

def imagem_cloudinary(url: str) -> bool:
    try:
        return urlparse(url).hostname == "res.cloudinary.com"
    except (TypeError, ValueError) as e:
        logger.error(f"Erro ao validar URL Cloudinary: {e}")
        return False

def obter_imagens_cloudinary(produto: dict) -> list[str]:
    imagens = [produto.get("imagem"), *(produto.get("galeria") or [])]
    return list(dict.fromkeys(url for url in imagens if isinstance(url, str) and imagem_cloudinary(url)))

def processar_variante(collection, produto, variante, imagens_modelo, indice_variante, total):
    variante_id = variante.get("_id")
    if not variante_id:
        print(f"  → Variante {indice_variante} sem _id; não foi possível associar imagens.")
        return

    imagens_existentes = [
        url for url in (variante.get("imagens") or [])
        if isinstance(url, str) and imagem_cloudinary(url)
    ]
    if imagens_existentes:
        print(f"  → {variante.get('cor', '')} {variante.get('capacidade', '')}: já possui imagem Cloudinary.")
        return

    urls_cloudinary = imagens_modelo[:IMAGENS_POR_PRODUTO]
    if not urls_cloudinary:
        nome_variante = variante.get("nomeLegado") or (
            f"{variante.get('nome', '')} {variante.get('cor', '')} {variante.get('capacidade', '')}"
        ).strip()
        urls = buscar_imagens_serpapi(nome_variante, IMAGENS_POR_PRODUTO)
        for idx, url in enumerate(urls, 1):
            print(f"  → Enviando imagem {idx} de {variante.get('cor', '')} {variante.get('capacidade', '')}...")
            url_final = upload_cloudinary(
                url,
                f"{colecao_mongo_id}_{variante_id}_{limpar_nome(nome_variante)}",
                idx
            )
            if url_final:
                urls_cloudinary.append(url_final)

    if urls_cloudinary:
        resultado = collection.update_one(
            {"_id": produto["_id"], "variants._id": variante_id},
            {"$set": {"variants.$.imagens": urls_cloudinary}}
        )
        if resultado.matched_count and resultado.modified_count:
            print(f"  → Imagens associadas à variante {variante.get('sku', variante_id)}.")
        elif resultado.matched_count:
            print("  → Imagens da variante já estavam atualizadas.")
        else:
            print(f"  → Variante {variante.get('sku', variante_id)} não encontrada.")
    else:
        print(f"  → Nenhuma imagem encontrada para {variante.get('cor', '')} {variante.get('capacidade', '')}.")

def processar_sem_variantes(collection, produto, nome, nome_limpo, imagens_modelo):
    if imagens_modelo:
        print("  → Produto já tem imagem Cloudinary, pulando.")
        return

    urls = buscar_imagens_serpapi(nome, IMAGENS_POR_PRODUTO)
    if not urls:
        print("  → Nenhuma imagem encontrada")
        return

    urls_cloudinary = []
    for idx, url in enumerate(urls, 1):
        print(f"  → Enviando imagem {idx} para Cloudinary...")
        url_final = upload_cloudinary(url, nome_limpo, idx)
        if url_final:
            urls_cloudinary.append(url_final)

    if urls_cloudinary:
        resultado = collection.update_one(
            {"_id": produto["_id"]},
            {"$set": {"imagem": urls_cloudinary[0], "galeria": urls_cloudinary}}
        )
        if resultado.matched_count and resultado.modified_count:
            print("  → Imagens Cloudinary associadas ao produto no MongoDB.")
        elif resultado.matched_count:
            print("  → Imagens do produto já estavam atualizadas.")
        else:
            print(f"  → Produto não encontrado em {MONGODB_DB}.{MONGODB_COLLECTION}.")

def main():
    validar_credenciais()
    collection, produtos = conectar_e_obter_produtos()

    for i, produto in enumerate(produtos, 1):
        nome = produto.get("nome", "Sem nome")
        produto_id = produto["_id"]
        nome_limpo = limpar_nome(nome)
        imagens_modelo = obter_imagens_cloudinary(produto)
        variantes = produto.get("variantes") or []

        print(f"\n[{i}/{len(produtos)}] {nome}")

        if variantes:
            for indice_variante, variante in enumerate(variantes, 1):
                print(f"\n  → Processando variante {indice_variante} de {len(variantes)}")
                processar_variante(collection, produto, variante, imagens_modelo, indice_variante, len(produtos))
        else:
            processar_sem_variantes(collection, produto, nome, nome_limpo, imagens_modelo)

        time.sleep(DELAY_ENTRE_PRODUTOS)

    print("\n✅ Processo finalizado!")

if __name__ == "__main__":
    main()