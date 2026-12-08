import json
import re
from pathlib import Path
from google.oauth2 import service_account
from googleapiclient.discovery import build

# ================= CONFIGURAÇÕES =================
SCOPES = ['https://www.googleapis.com/auth/drive.readonly']
SERVICE_ACCOUNT_FILE = './catalogoplace-fe1b8fe4c9c9.json'  # caminho para seu JSON
PASTA_RAIZ_DRIVE_ID = '1K4kC_leVasBKCQSh48zNJ8X87tnSwtX4'  # fica na URL da pasta

# ==================================================

def get_drive_service():
    creds = service_account.Credentials.from_service_account_file(
        SERVICE_ACCOUNT_FILE, scopes=SCOPES
    )
    return build('drive', 'v3', credentials=creds)

def listar_imagens_pasta(service, pasta_id):
    """Lista todas as imagens dentro de uma pasta e retorna links diretos"""
    results = service.files().list(
        q=f"'{pasta_id}' in parents and mimeType contains 'image/'",
        fields="files(id, name)",
        orderBy="name"
    ).execute()
    arquivos = results.get('files', [])

    # Ordena por nome para manter img1, img2, img3
    arquivos.sort(key=lambda x: x['name'])

    # Converte para link direto para embutir no site
    # Formato: https://drive.google.com/uc?export=download&id=ID_DA_IMAGEM
    links = [
        f"https://drive.google.com/uc?export=download&id={arq['id']}"
        for arq in arquivos
    ]
    return links

def buscar_pasta_por_slug(service, nome_slug, pasta_raiz_id):
    """Encontra a pasta do produto pelo nome/slug dentro da pasta raiz"""
    query = f"'{pasta_raiz_id}' in parents and name = '{nome_slug}' and mimeType = 'application/vnd.google-apps.folder'"
    results = service.files().list(q=query, fields="files(id, name)").execute()
    pastas = results.get('files', [])
    if pastas:
        return pastas[0]['id']
    return None

def atualizar_produtos_com_imagens():
    # Carrega produtos existentes
    with open('../produtos.json', 'r', encoding='utf-8') as f:
        produtos = json.load(f)

    service = get_drive_service()
    alteracoes = 0

    for produto in produtos:
        # Usa o slug ou cria um a partir do nome
        slug = produto.get('slug', re.sub(r'[^a-z0-9]+', '-', produto['nome'].lower()).strip('-'))

        print(f"Processando: {produto['nome']} → {slug}")

        pasta_id = buscar_pasta_por_slug(service, slug, PASTA_RAIZ_DRIVE_ID)
        if not pasta_id:
            print(f"  ⚠️ Pasta não encontrada: {slug}")
            continue

        imagens = listar_imagens_pasta(service, pasta_id)
        if imagens:
            produto['imagens'] = imagens[:3]  # pega só as 3 primeiras
            alteracoes += 1
            print(f"  ✅ {len(imagens)} imagens vinculadas")

    # Salva de volta
    with open('../produtos.json', 'w', encoding='utf-8') as f:
        json.dump(produtos, f, ensure_ascii=False, indent=2)

    print(f"\n🎉 Concluído! {alteracoes} produtos atualizados.")

if __name__ == '__main__':
    atualizar_produtos_com_imagens()
