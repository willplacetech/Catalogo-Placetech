"""corrigir_imagens_cores_todos_3fotos.py — RODADA 4b (CORES — 3 FOTOS POR COR): adapta o script da rodada 4
para TODOS os produtos do catálogo PlaceTech que têm variantes com cor.

Regra do Wilquer (10/12/2026): se um produto tem 2 cores disponíveis, colocar
APENAS fotos dessas cores — cada variante leva só a foto da sua cor, nada de
foto de cor que não é vendida. Por isso este script trabalha com fotos POR COR
(variants[].imagens de cada variante recebe só a foto da cor dela).

Regra do Wilquer (10/12/2026) — ocultar sem imagem aceitável: depois de tentar
corrigir cada produto, se ele terminar sem nenhuma imagem aceitável (nenhuma
cor com foto verificada, ou imagem principal placeholder/morta), o produto é
marcado com `disponivel: false` no MongoDB e vai para o relatório como
"oculto para revisão manual" (nome, _id, motivo) — o Wilquer reativa
manualmente no admin. Se só ALGUMAS cores ficarem sem foto verificada, o
produto continua visível e só essas variantes são marcadas com
`variants[].disponivel: false`. O script NUNCA reativa nada (nunca põe
`disponivel: true` em produto ou variante). O front esconde produtos com
`disponivel === false` e variantes com `disponivel === false`
(Front/src/utils/variantes.js: varianteDisponivel).

O que este script faz:
  FASE 1 — entradas manuais já verificadas da 3D (8 teclados Magic Keyboard
  com foto por cor Branco/Preto + iPhone 18 Pro Vermelho com o render
  Burgundy). As URLs verificadas da 3D são reaproveitadas como a 1ª foto
  de cada cor — as demais (até 3) vêm da busca, sem repetir a manual.
  FASE 2 — descoberta em tempo de execução: lê TODOS os produtos do banco
  que têm variantes com cor (campo `variants[].cor`), agrupa por produto e
  lista as cores vendidas de cada um. Para cada produto + cor com menos de
  3 fotos aceitáveis, busca fotos verificadas daquele modelo exato NAQUELA
  cor exata com o pipeline v3 (DuckDuckGo site oficial/geral/Amazon/Mercado
  Livre/Magazine Luiza + Google Imagens e Bing Imagens como fallback; filtro
  por modelo E cor no título/página; dedupe de imagens por conteúdo). Sem
  foto verificada, a cor é PULADA e vai para o relatório — nunca se anexa
  imagem aleatória ou de outra cor.

Aplicação por cor (regra do Wilquer):
  - cada variante recebe SÓ a(s) foto(s) da sua cor (até 3 fotos distintas
    verificadas — ângulo ou loja diferente; dedupe por conteúdo: aHash via
    Pillow ou sha256 — a mesma foto em 2 lojas tem URL diferente, então
    comparar URL não basta). Se existirem menos de 3 fotos verificadas p/ a cor, usa as que
houver e o relatório registra a cor como "com menos de 3 fotos".
  - a cor do banco é normalizada PT/EN/ES antes de casar com a foto e é a
    cor normalizada que vai p/ o relatório (Black/preto/negro -> preto;
    gris -> cinza; 'Titanio con correa de silicona en gris' -> titanio).
  - a galeria do produto passa a ter só fotos das cores vendidas;
  - foto de cor não vendida é removida de TODOS os lugares: da galeria do
    produto E das imagens de cada variante (a página exibe as imagens da
    variante selecionada — foi o caso do prateado do iPhone 18 Pro, que
    tinha saído da galeria na 3D mas continuava nas imagens da variante
    Azul). A remoção vale p/ fotos que a reconstrução da galeria descartou
    (não representam nenhuma cor vendida); URLs do Cloudinary são mantidas.
  - a imagem principal fica com a foto da primeira cor/variante.
  - URLs do Cloudinary NUNCA são sobrescritas. Os arquivos antigos do
    Drive NÃO são apagados. Nada é apagado nem fundido: a suspeita de
    duplicata (abaixo) só vai para o relatório.

Retomada e lotes: o progresso fica em `relatorio-cores-todos-3fotos.json`
(relatório NOVO — o da rodada de 2 fotos não é lido; produto já com 3 fotos
por cor é pulado na próxima execução; cor cuja variante já tem 3 fotos
aceitáveis também é pulada, não se pesquisa de novo). `--marca` e `--limite` permitem rodar em lotes (o catálogo tem ~451
produtos; buscar centenas de fotos leva horas e esbarra em throttle dos
buscadores — o script para sozinho após 3 rate-limits seguidos e pode ser
retomado depois).

Limitações honestas (ler antes de rodar):
  - Não dá para saber daqui quantos produtos/cores existem sem o banco — a
    lista é descoberta na hora da execução.
  - Fotos já existentes no Drive/Cloudinary são confiadas (o script não
    revalida o conteúdo delas visualmente): uma foto errada mas viva só é
    detectada vendo a foto ou na revisão manual.
  - O filtro de cor é por texto (título/página): se nenhum resultado trouxer
    a cor no texto, a cor é pulada — melhor pular do que anexar foto errada.
  - Cores com nomes fora do mapa PT/EN/ES usam o próprio nome como termo de
    busca e não casam com foto de outro nome — vão p/ revisão manual.
  - Cada produto leva ~1–4 minutos (buscas + downloads); 451 produtos são
    muitas horas — rode em lotes com --marca/--limite.

Uso (na pasta Back, com o mesmo .env dos outros scripts):
  python corrigir_imagens_cores_todos.py --dry-run            # só mostra o que trocaria/ocultaria
  python corrigir_imagens_cores_todos.py                      # faz a correção de verdade
  python corrigir_imagens_cores_todos.py --auto               # não pergunta nada (pula se houver 2 candidatos)
  python corrigir_imagens_cores_todos.py --marca Apple        # só produtos Apple
  python corrigir_imagens_cores_todos.py --marca Apple,Xiaomi --limite 20
  python corrigir_imagens_cores_todos.py --limite 30          # só os 30 primeiros (ordem marca+nome)

NÃO rode junto com outro script de correção — um por vez.

Pré-requisitos: pip install ddgs pymongo google-api-python-client google-auth python-dotenv requests pillow
"""
import argparse
import hashlib
import json
import os
import random
import re
import sys
import time
import unicodedata
import requests
from pathlib import Path
from urllib.parse import urlparse

from pymongo import MongoClient
from bson import ObjectId
from googleapiclient.discovery import build
from googleapiclient.http import MediaFileUpload
from google.oauth2.credentials import Credentials
from google.auth.transport.requests import Request
from dotenv import load_dotenv

try:
    from ddgs import DDGS
except ImportError:
    from duckduckgo_search import DDGS  # fallback p/ compatibilidade

try:
    from PIL import Image
    _TEM_PIL = True
except Exception:
    Image = None
    _TEM_PIL = False

load_dotenv()

MONGODB_URI = os.getenv("MONGODB_URI")
GDRIVE_ROOT_ID = os.getenv("GDRIVE_ROOT_FOLDER_ID")
GOOGLE_REFRESH_TOKEN = os.getenv("GOOGLE_REFRESH_TOKEN", "").strip().strip('"').strip("'")
GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID", "")
GOOGLE_CLIENT_SECRET = os.getenv("GOOGLE_CLIENT_SECRET", "")

RELATORIO = Path("relatorio-cores-todos-3fotos.json")
TMP_DIR = Path("tmp_cores")
FOTOS_POR_COR_ALVO = 3  # fotos distintas por cor (ideal)
HEADERS = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"}

# Hosts mortos conhecidos (levantamento 09/12/2026: buckets não existem / 404).
HOSTS_MORTOS = [
    "cbtxozpvwesjbbqeefmb.supabase.co",
    "ifonte.com",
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
    "gamer", "rgb", "mecânico", "mecanico",
    "diagrama", "layout de teclado", "teclas de função", "teclas de funcao",
    "keyboard layout",
]

# Palavras que estão no nome do produto no banco mas quase nunca aparecem no
# título do resultado — o filtro de relevância ignora elas na comparação.
FILLER_MATCH = {"com", "chip", "geracao", "peca", "pecas"}

# Sinônimos de cor (chave normalizada -> termos aceitos no filtro, PT + EN + ES).
# Cor fora do mapa usa o próprio nome como termo de busca.
CORES_SINONIMOS = {
    "branco": ["branco", "white", "blanco", "blanca"],
    "preto": ["preto", "black", "negro", "negra"],
    "azul": ["azul", "blue"],
    "azul claro": ["azul claro", "light blue", "azul claro"],
    "azul escuro": ["azul escuro", "dark blue", "azul oscuro"],
    "vermelho": ["vermelho", "red", "rojo", "roja"],
    "verde": ["verde", "green"],
    "verde escuro": ["verde escuro", "dark green", "verde oscuro"],
    "verde agua": ["verde agua", "aqua"],
    "rosa": ["rosa", "pink"],
    "roxo": ["roxo", "purple", "morado", "purpura"],
    "lilas": ["lilas", "lilac", "lila"],
    "amarelo": ["amarelo", "yellow", "amarillo"],
    "laranja": ["laranja", "orange", "naranja"],
    "cinza": ["cinza", "gray", "grey", "gris"],
    "cinza espacial": ["cinza espacial", "space gray", "space grey", "gris espacial"],
    "grafite": ["grafite", "graphite", "grafito"],
    "dourado": ["dourado", "gold", "dorado"],
    "prateado": ["prateado", "silver", "plata", "plateado"],
    "marrom": ["marrom", "brown", "marron"],
    "bege": ["bege", "beige"],
    "titanio": ["titanio", "titanium"],
    "titanio natural": ["titanio natural", "natural titanium"],
    "titanio azul": ["titanio azul", "blue titanium"],
    "titanio branco": ["titanio branco", "white titanium", "titanio blanco"],
    "titanio preto": ["titanio preto", "black titanium", "titanio negro"],
    "meia noite": ["meia noite", "midnight", "medianoche"],
    "estelar": ["estelar", "starlight"],
    "vinho": ["vinho", "burgundy", "wine", "burdeos"],
    "ciano": ["ciano", "cyan", "cian"],
    "creme": ["creme", "cream", "crema"],
    "transparente": ["transparente", "clear", "transparent"],
    "multicolor": ["multicolor", "multi"],
    "camuflagem": ["camuflagem", "camo", "camouflage", "camuflaje"],
    "cinza chumbo": ["cinza chumbo", "lead gray", "gris plomo"],
    "ouro": ["ouro", "gold", "oro"],
    "cobre": ["cobre", "copper"],
    "prata": ["prata", "silver"],
}

# Termo -> cor (p/ rejeitar resultado que traz OUTRA cor no título).
TERMO_PARA_COR = {}
for _chave, _termos in CORES_SINONIMOS.items():
    for _t in _termos:
        TERMO_PARA_COR[_t] = _chave


def normalizar_cor(cor_raw):
    """Normaliza o nome da cor do banco p/ a chave canônica em PT, antes de
    casar variante <-> foto e antes de gravar no relatório. O banco tem os
    três idiomas: 'Black', 'preto' e 'negro' -> 'preto'; 'gris' -> 'cinza';
    'rojo' -> 'vermelho'. Nomes compostos usam a PRIMEIRA cor mencionada
    (a principal): 'Titanio con correa de silicona en gris' -> 'titanio'.
    Termo mais específico vence no mesmo ponto ('cinza espacial' antes de
    'cinza'; 'titanio natural' antes de 'titanio'). Sem termo conhecido,
    devolve o nome normalizado — a cor não casa com nenhuma foto e vai para
    revisão manual (não inventa foto de outra cor)."""
    texto = normalizar(cor_raw or "")
    if not texto:
        return ""
    achados = []
    for termo, chave in TERMO_PARA_COR.items():
        m = re.search(rf"\b{re.escape(termo)}\b", texto)
        if m:
            achados.append((m.start(), -len(termo), chave))
    if achados:
        achados.sort()
        return achados[0][2]
    return texto

# Site oficial por marca (p/ a consulta restrita do DDG).
MARCA_SITE = {
    "apple": "apple.com",
    "xiaomi": "mi.com",
    "redmi": "mi.com",
    "poco": "mi.com",
    "garmin": "garmin.com",
    "samsung": "samsung.com",
    "jbl": "jbl.com",
    "anker": "anker.com",
    "sony": "sony.com",
    "lenovo": "lenovo.com",
    "logitech": "logitech.com",
    "razer": "razer.com",
    "hyperx": "hyperx.com",
    "amazfit": "amazfit.com",
    "huawei": "huawei.com",
    "motorola": "motorola.com",
    "asus": "asus.com",
    "acer": "acer.com",
    "dell": "dell.com",
    "hp": "hp.com",
}

# Palavras que desambiguam a busca (tipo do produto), inferidas do nome/categoria.
TIPO_PALAVRAS = [
    ("iphone", "smartphone"), ("ipad", "tablet"), ("macbook", "notebook"),
    ("imac", "computador"), ("mac mini", "computador"), ("mac studio", "computador"),
    ("airpods", "fone"), ("buds", "fone"), ("watch", "smartwatch"),
    ("band", "smartwatch"), ("keyboard", "teclado"), ("teclado", "teclado"),
    ("mouse", "mouse"), ("camera", "camera"), ("tv", "tv"),
    ("box", "tv"), ("stick", "tv"), ("vacuum", "aspirador robo"),
    ("purifier", "purificador"), ("power bank", "power bank"),
    ("screwdriver", "parafusadeira"), ("parafusadeira", "parafusadeira"),
    ("projetor", "projetor"), ("projector", "projetor"),
    ("sound", "caixa de som"), ("caixa de som", "caixa de som"),
    ("airtag", "rastreador"), ("tag", "rastreador"), ("pen", "tablet"),
    ("pad", "tablet"), ("phone", "smartphone"), ("fone", "fone"),
    ("relogio", "smartwatch"), ("pulseira", "smartwatch"),
    ("notebook", "notebook"), ("tablet", "tablet"),
    ("computador", "computador"), ("smartphone", "smartphone"),
    ("celular", "smartphone"), ("console", "console"),
    ("controle", "controle"), ("carregador", "carregador"),
    ("cabo", "cabo"), ("adaptador", "adaptador"), ("hub", "hub"),
    ("monitor", "monitor"), ("impressora", "impressora"),
]

# Variantes de modelo irmão: se o nome do alvo NÃO contém a palavra, um
# resultado que a traga junto do modelo é rejeitado (ex.: "iPhone 12" não
# pode casar com "iPhone 12 Pro"). "se"/"fe" ficam de fora: genéricos demais
# em títulos em português.
IRMAOS_EXCLUIR = ["max", "plus", "ultra", "pro", "mini", "lite", "air", "note", "fold", "flip"]

# Status que encerram o produto (não são retentados na próxima execução).
STATUS_TERMINAIS = {"corrigido", "ja_corrigido", "oculto_para_revisao_manual", "ja_oculto", "multiplos_candidatos"}

# fotos_por_cor: chave = cor canônica em PT (ver normalizar_cor) -> LISTA de
# até 3 fotos verificadas {"url", "arquivo"}. Hoje a 3D só tem 1 foto por cor
# — as demais vêm da busca (top-up até 3, sem repetir o conteúdo da manual).
# verificada por cor — a lista fica com 1 e o relatório registra a cor
# como "com só 1 foto". Cada variante recebe SÓ as fotos da sua cor.
MANUAL = [
    {
        "nome": "Magic Keyboard iPad 7ª/8ª/9ª/Air 3/Pro 3",
        "match": ["magic keyboard", "ipad 7", "air 3"],
        "excluir": ["touch id", "m4", "m5"],
        "pasta": "magic-keyboard-ipad-classico-11",
        "fotos_por_cor": {
            "branco": [{
                "url": "https://www.apple.com/v/ipad-keyboards/q/images/overview/selector/selector_magic_keyboard__b54m394fa2b6_large.jpg",
                "arquivo": "magic_keyboard_ipad_classico_11_branco.jpg",
            }],
            "preto": [{
                "url": "https://d3gqasl9vmjfd8.cloudfront.net/e2879877-eb57-40b0-a20a-77b71cff265a.png",
                "arquivo": "magic_keyboard_ipad_classico_11_preto.jpg",
            }],
        },
    },
    {
        "nome": "Magic Keyboard iPad Pro 12,9 (2021) A2480",
        "match": ["magic keyboard", "a2480"],
        "excluir": ["touch id"],
        "pasta": "magic-keyboard-ipad-pro-129-2021",
        "fotos_por_cor": {
            "branco": [{
                "url": "https://d3gqasl9vmjfd8.cloudfront.net/7d7f36eb-123d-4f08-9ab9-b72a758a3376.jpg",
                "arquivo": "magic_keyboard_ipad_pro_129_2021_branco.jpg",
            }],
            "preto": [{
                "url": "https://d3gqasl9vmjfd8.cloudfront.net/db71deb4-dc5d-4e3e-bba6-f3fb4dc91ecf.jpg",
                "arquivo": "magic_keyboard_ipad_pro_129_2021_preto.jpg",
            }],
        },
    },
    {
        "nome": "Magic Keyboard com Touch ID para modelos de Mac (USB-C)",
        "match": ["magic keyboard", "touch id", "mac"],
        "excluir": ["numerico", "numeric", "keypad", "teclado numerico"],
        "pasta": "magic-keyboard-touch-id-mac-usb-c",
        "fotos_por_cor": {
            "branco": [{
                "url": "https://pisces.bbystatic.com/image2/BestBuy_US/images/products/6276/6276711_sd.jpg",
                "arquivo": "magic_keyboard_touch_id_mac_usb_c_branco.jpg",
            }],
        },
    },
    {
        "nome": "Magic Keyboard para iPad Pro de 13 polegadas (M5)",
        "match": ["magic keyboard", "pro", "13", "m5"],
        "excluir": ["touch id", "air"],
        "pasta": "magic-keyboard-ipad-pro-13-m5",
        "fotos_por_cor": {
            "branco": [{
                "url": "https://content.abt.com/image.php/abcac56056a0b1f5e5bb9d7c45228c01?image=/images/products/BDP_Images/apple-case-MWR43LLA-front-view.jpg&ck=2&width=1000&height=1000&canvas",
                "arquivo": "magic_keyboard_ipad_pro_13_m5_branco.jpg",
            }],
            "preto": [{
                "url": "https://d3gqasl9vmjfd8.cloudfront.net/38169463-7226-4b55-903d-ba729fb96030.png",
                "arquivo": "magic_keyboard_ipad_pro_13_m5_preto.jpg",
            }],
        },
    },
    {
        "nome": "Magic Keyboard para iPad Pro de 11 polegadas (M5)",
        "match": ["magic keyboard", "pro", "11", "m5"],
        "excluir": ["touch id", "air"],
        "pasta": "magic-keyboard-ipad-pro-11-m5",
        "fotos_por_cor": {
            "branco": [{
                "url": "https://content.abt.com/image.php/223172c86c8060caee8719e586247481?image=/images/products/BDP_Images/apple-case-MWR03LLA-front-view.jpg&ck=2&width=1000&height=1000&canvas",
                "arquivo": "magic_keyboard_ipad_pro_11_m5_branco.jpg",
            }],
            "preto": [{
                "url": "https://content.abt.com/image.php/456cea2b3d9c8b32a27df34167dcfc61?image=/images/products/BDP_Images/apple-case-MWR23LLA-front-view.jpg&ck=2&width=1000&height=1000&canvas",
                "arquivo": "magic_keyboard_ipad_pro_11_m5_preto.jpg",
            }],
        },
    },
    {
        "nome": "Magic Keyboard para iPad Pro de 13 polegadas (M4)",
        "match": ["magic keyboard", "pro", "13", "m4"],
        "excluir": ["touch id", "air"],
        "pasta": "magic-keyboard-ipad-pro-13-m4",
        "fotos_por_cor": {
            "branco": [{
                "url": "https://content.abt.com/image.php/abcac56056a0b1f5e5bb9d7c45228c01?image=/images/products/BDP_Images/apple-case-MWR43LLA-front-view.jpg&ck=2&width=1000&height=1000&canvas",
                "arquivo": "magic_keyboard_ipad_pro_13_m4_branco.jpg",
            }],
            "preto": [{
                "url": "https://d3gqasl9vmjfd8.cloudfront.net/38169463-7226-4b55-903d-ba729fb96030.png",
                "arquivo": "magic_keyboard_ipad_pro_13_m4_preto.jpg",
            }],
        },
    },
    {
        "nome": "Magic Keyboard iPad Air 13\"",
        "match": ["magic keyboard", "air 13"],
        "excluir": ["touch id", "m5", "m4", "pro"],
        "pasta": "magic-keyboard-ipad-air-13",
        "fotos_por_cor": {
            "branco": [{
                "url": "https://content.abt.com/image.php/ee84d5f4ee118341a0d6732f190988b8?image=/images/products/BDP_Images/apple-magic-keyboard-MDFW4LLA.jpg&ck=2&width=1000&height=1000&canvas",
                "arquivo": "magic_keyboard_ipad_air_13_branco.jpg",
            }],
            "preto": [{
                "url": "https://content.abt.com/image.php/576b83c14ea7aaf8c04be82431fb149a?image=/images/products/BDP_Images/apple-keyboard-case-MGYY4LLA-front.jpg&ck=2&width=1000&height=1000&canvas",
                "arquivo": "magic_keyboard_ipad_air_13_preto.jpg",
            }],
        },
    },
    {
        "nome": "Magic Keyboard iPad Air 11\"",
        "match": ["magic keyboard", "air 11"],
        "excluir": ["touch id", "m5", "m4", "pro"],
        "pasta": "magic-keyboard-ipad-air-11",
        "fotos_por_cor": {
            "branco": [{
                "url": "https://pisces.bbystatic.com/image2/BestBuy_US/images/products/6589/6589023_sd.jpg",
                "arquivo": "magic_keyboard_ipad_air_11_branco.jpg",
            }],
            "preto": [{
                "url": "https://pisces.bbystatic.com/image2/BestBuy_US/images/products/6556/6556933_sd.jpg",
                "arquivo": "magic_keyboard_ipad_air_11_preto.jpg",
            }],
        },
    },
]

# Alvo extra: iPhone 18 Pro — só Azul e Vermelho. A foto do Vermelho (Burgundy)
# existe na galeria, mas selecionar Vermelho não troca a foto (continua o azul),
# e a galeria ainda tem um iPhone prateado/branco, cor que NÃO é vendida.
# O script: sobe a foto vermelha verificada, põe como imagem da variante
# Vermelho, deixa a Azul como está e refaz a galeria só com Azul + Vermelho.
IPHONE_18_PRO = {
    "nome": "iPhone 18 Pro",
    "id": "6b0f2ef1f0e1bbd9e8d0bd99",
    "match": ["iphone 18 pro"],
    "excluir": ["max", "duo", "pro max"],
    "pasta": "iphone-18-pro-vermelho",
    "cor_alvo": "vermelho",
    "fotos_vermelho": [{
        "url": "https://cdn.shopify.com/s/files/1/0641/9388/8321/files/50100751_1093418.png?v=1789006711&width=600&height=720&crop=center",
        "arquivo": "iphone_18_pro_vermelho.png",
    }],
    "cor_manter": "azul",
}

# Observação sem alteração no banco: suspeita de duplicata.
OBSERVACOES_SEM_ALTERACAO = [
    "DUPLICATA SUSPEITA (nada alterado/removido): 'Teclado para iPad Pro M4/M5 11 "
    "polegadas' (foto certa, R$ 3.068,00) x 'Magic Keyboard para iPad Pro de 11 "
    "polegadas (M5)' (foto errada, mesmo preço). Verificar com o Wilquer se é "
    "duplicata antes de qualquer merge/exclusão."
]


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


def enviar_e_publicar(drive, pasta_id, caminho_arquivo, nome_no_drive, mimetype="image/jpeg"):
    media = MediaFileUpload(str(caminho_arquivo), mimetype=mimetype, resumable=True)
    arquivo = drive.files().create(
        body={"name": nome_no_drive, "parents": [pasta_id]}, media_body=media, fields="id"
    ).execute()
    drive.permissions().create(fileId=arquivo["id"], body={"role": "reader", "type": "anyone"}).execute()
    return f"https://drive.google.com/thumbnail?id={arquivo['id']}&sz=w1200"


def baixar_imagem(url, caminho_destino):
    """Baixa a imagem e confere que é um JPEG, PNG ou WebP válido (magic bytes).

    Retorna o mimetype detectado. Algumas URLs terminam em .png mas servem
    JPEG (ex.: Woot) — vale o conteúdo, não a extensão.
    """
    resp = requests.get(url, headers=HEADERS, timeout=60)
    resp.raise_for_status()
    dados = resp.content
    if len(dados) < 5000:
        raise Exception("Arquivo baixado muito pequeno (< 5 KB).")
    if dados[:3] == b"\xff\xd8\xff":
        mimetype = "image/jpeg"
    elif dados[:8] == b"\x89PNG\r\n\x1a\n":
        mimetype = "image/png"
    elif dados[:4] == b"RIFF" and dados[8:12] == b"WEBP":
        mimetype = "image/webp"
    else:
        raise Exception("Arquivo baixado não é um JPEG, PNG nem WebP válido.")
    caminho_destino.write_bytes(dados)
    return mimetype


# ==================================================
# BUSCA COM FILTRO DE RELEVÂNCIA + COR (pipeline v3 adaptado)
# ==================================================
def _limpar_url_json(u):
    """Desescapa URL vinda de JSON embutido em HTML (barras e codigos unicode escapados)."""
    return u.replace("\\/", "/").replace("\\u003d", "=").replace("\\u0026", "&")


def _normalizar_url(url):
    """URL sem query/fragmento, p/ dedupe (mesma foto com tracking diferente)."""
    return str(url or "").split("?")[0].split("#")[0].rstrip("/").lower()


def termos_cor(cor_norm):
    """Termos aceitos no filtro para uma cor (PT + EN + ES). Cor fora do mapa usa
    o próprio nome como termo."""
    return CORES_SINONIMOS.get(cor_norm, [cor_norm])


def _tem_cor(texto, termos):
    """True se algum termo da cor aparece no texto (fronteira de palavra)."""
    return any(re.search(rf"\b{re.escape(t)}\b", texto) for t in termos)


def _tem_outra_cor(titulo, cor_alvo_key):
    """True se o título traz uma cor DIFERENTE da alvo (ex.: título com
    "Azul e Vermelho" é ambíguo — rejeita). "black friday" não conta como cor."""
    titulo = titulo.replace("black friday", " ")
    for termo, chave in sorted(TERMO_PARA_COR.items(), key=lambda kv: -len(kv[0])):
        if chave != cor_alvo_key and re.search(rf"\b{re.escape(termo)}\b", titulo):
            return True
    return False


def _filtrar_resultados_com_cor(resultados, tokens, excluir, termos_cor_lista, cor_alvo_key):
    """Filtro de relevância v2 do v3 (modelo + excluir irmão + blocklist) MAIS
    o portão de cor: o resultado precisa trazer a cor alvo no texto e NÃO
    pode trazer outra cor no título. Relevância em 2 níveis (o 1º que casar
    vale): 1. estrito: todas as palavras do token do modelo; 2. núcleo:
    token sem palavras-filler (com/chip/geração/peça)."""
    bons = []
    for r in resultados:
        texto = normalizar(f"{r.get('title', '')} {r.get('url', '')} {r.get('source', '')}")
        titulo = normalizar(r.get("title", ""))
        palavras = set(texto.split())
        frases_nucleo = []
        for t in tokens:
            nuc = [w for w in normalizar(t).split() if w not in FILLER_MATCH]
            if nuc:
                frases_nucleo.append(" ".join(nuc[1:]) if len(nuc) > 2 else " ".join(nuc))
        ok = False
        for t in tokens:
            todas = set(normalizar(t).split())
            if todas <= palavras:
                ok = True
                break
            nuc = [w for w in normalizar(t).split() if w not in FILLER_MATCH]
            if nuc and set(nuc) <= palavras:
                ok = True
                break
        if not ok:
            continue
        if excluir:
            rejeitado = False
            titulo_palavras = set(titulo.split())
            for frase in frases_nucleo:
                for ex in excluir:
                    exn = normalizar(ex)
                    if re.search(rf"\b{re.escape(frase)}\s+{re.escape(exn)}\b", titulo):
                        rejeitado = True
                    nucleo_palavras = set(frase.split())
                    if (nucleo_palavras and re.search(rf"\b{re.escape(exn)}\b", titulo)
                            and nucleo_palavras <= titulo_palavras):
                        rejeitado = True
            if rejeitado:
                continue
        if any(normalizar(b) in texto for b in BLOCKLIST):
            continue
        if not _tem_cor(texto, termos_cor_lista):
            continue
        if _tem_outra_cor(titulo, cor_alvo_key):
            continue
        if r.get("image"):
            bons.append({"image": r["image"], "title": r.get("title", ""), "source": r.get("url", "") or r.get("source", "")})
    return bons


def _executar_ddgs_filtrado_cor(ddgs, query, tokens, excluir, termos_cor_lista, cor_alvo_key, limite=8, tentativas=3):
    """Busca no DDG e devolve SÓ resultados que passam no filtro (modelo + cor).
    Retorna (resultados, rate_limitado)."""
    for tentativa in range(tentativas):
        try:
            resultados = ddgs.images(query, region="br-pt", safesearch="moderate", max_results=limite)
            if not resultados:
                print("     ⚠ DuckDuckGo devolveu 0 resultados (possível rate-limit) — aguardando 30s...")
                time.sleep(30)
                resultados = ddgs.images(query, region="br-pt", safesearch="moderate", max_results=limite)
                if not resultados:
                    return [], True
            return _filtrar_resultados_com_cor(resultados, tokens, excluir, termos_cor_lista, cor_alvo_key), False
        except Exception as e:
            msg = str(e)
            print(f"     ⚠ Erro na consulta '{query}' (tentativa {tentativa + 1}/{tentativas}): {msg[:150]}")
            if tentativa < tentativas - 1:
                espera = 15 * (2 ** tentativa)
                print(f"     ⏳ Aguardando {espera}s antes de tentar de novo...")
                time.sleep(espera)
    return [], True


_UA_NAVEGADOR = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
}


def _buscar_google_imagens_cor(query, tokens, excluir, termos_cor_lista, cor_alvo_key, limite=8):
    """Google Imagens (SÓ imagens: tbm=isch), sem API. Retorna (resultados, bloqueado)."""
    try:
        resp = requests.get(
            "https://www.google.com/search",
            params={"tbm": "isch", "q": query, "hl": "pt-BR", "safe": "active"},
            headers=_UA_NAVEGADOR, timeout=25,
        )
        if resp.status_code != 200 or "consent.google.com" in resp.text:
            print(f"     ⚠ Google Imagens bloqueou (HTTP {resp.status_code}) — seguindo p/ o próximo provedor")
            return [], True
        urls = re.findall(r'"ou":"([^"]+)"', resp.text)
        titulos = re.findall(r'"pt":"([^"]*)"', resp.text)
        brutos = []
        for i, u in enumerate(urls[:limite]):
            u = _limpar_url_json(u)
            if not u.startswith("http"):
                continue
            t = _limpar_url_json(titulos[i]) if i < len(titulos) else ""
            brutos.append({"image": u, "title": t, "url": u, "source": "google.com"})
        return _filtrar_resultados_com_cor(brutos, tokens, excluir, termos_cor_lista, cor_alvo_key), False
    except Exception as e:
        print(f"     ⚠ Erro no Google Imagens: {str(e)[:120]}")
        return [], True


def _buscar_bing_imagens_cor(query, tokens, excluir, termos_cor_lista, cor_alvo_key, limite=8):
    """Bing Imagens via endpoint async. Retorna (resultados, bloqueado)."""
    try:
        resp = requests.get(
            "https://www.bing.com/images/async",
            params={"q": query, "async": "1", "first": "1", "count": "35"},
            headers=_UA_NAVEGADOR, timeout=25,
        )
        if resp.status_code != 200:
            print(f"     ⚠ Bing Imagens bloqueou (HTTP {resp.status_code}) — seguindo p/ o próximo provedor")
            return [], True
        urls = re.findall(r'"murl":"([^"]+)"', resp.text)
        titulos = re.findall(r'"t":"([^"]+)"', resp.text)
        brutos = []
        for i, u in enumerate(urls[:limite]):
            u = _limpar_url_json(u)
            if not u.startswith("http"):
                continue
            t = _limpar_url_json(titulos[i]) if i < len(titulos) else ""
            brutos.append({"image": u, "title": t, "url": u, "source": "bing.com"})
        return _filtrar_resultados_com_cor(brutos, tokens, excluir, termos_cor_lista, cor_alvo_key), False
    except Exception as e:
        print(f"     ⚠ Erro no Bing Imagens: {str(e)[:120]}")
        return [], True


def _hash_imagem(caminho):
    """Hash do conteúdo p/ detectar a mesma foto com URL diferente.
    Com Pillow, usa hash perceptual simples (aHash 8x8) — pega até a mesma
    foto reencodificada por outra loja. Sem Pillow, cai p/ sha256 do arquivo."""
    try:
        dados = caminho.read_bytes()
        if _TEM_PIL:
            from io import BytesIO
            img = Image.open(BytesIO(dados)).convert("L").resize((8, 8))
            pixels = list(img.getdata())
            media = sum(pixels) / len(pixels)
            bits = "".join("1" if p > media else "0" for p in pixels)
            return ("ahash", bits)
        return ("sha256", hashlib.sha256(dados).hexdigest())
    except Exception:
        return ("sha256", hashlib.sha256(caminho.read_bytes()).hexdigest())


def _eh_duplicata(novo_hash, vistos):
    """True se o hash já está entre os vistos. aHash: distância de Hamming
    <= 6 (mesma foto reencodificada). sha256: igualdade exata."""
    tipo, valor = novo_hash
    for t, v in vistos:
        if tipo == "ahash" and t == "ahash":
            if sum(c1 != c2 for c1, c2 in zip(valor, v)) <= 6:
                return True
        elif tipo == "sha256" and t == "sha256" and valor == v:
            return True
    return False


def _excluir_automatico(nome_base_norm):
    """Variantes de modelo irmão que NÃO estão no nome do alvo (ex.: alvo
    'iPhone 12' exclui 'pro'/'max' — não pode casar com 'iPhone 12 Pro')."""
    palavras = set(nome_base_norm.split())
    return [t for t in IRMAOS_EXCLUIR if t not in palavras]


def inferir_tipo(doc):
    """Palavra que desambigua a busca, inferida de nome/categoria."""
    texto = normalizar(f"{doc.get('nome', '')} {doc.get('categoria', '')} {doc.get('modelo', '')}")
    for palavra, tipo in TIPO_PALAVRAS:
        if palavra in texto:
            return tipo
    return ""


def site_oficial(marca):
    return MARCA_SITE.get(normalizar(marca), "")


def slug_produto(doc):
    chave = str(doc.get("chaveModelo") or "").strip()
    if chave:
        return re.sub(r"[^a-z0-9]+", "-", chave.lower()).strip("-")
    return re.sub(r"[^a-z0-9]+", "-", f"{doc.get('marca', '')}-{doc.get('nome', '')}".lower()).strip("-")


def gerar_estrategias_cor(doc, cor_pt, cor_en, tipo, site):
    """Consultas de IMAGEM por cor, na ordem: DDG (site oficial, geral,
    geral em inglês, Amazon, Mercado Livre, Magazine Luiza, com tipo) ->
    Google Imagens -> Bing Imagens."""
    base = f"{doc.get('marca', '')} {doc.get('nome', '')}".strip()
    estrategias = []
    if site:
        estrategias.append(("DDG Site oficial", f"{base} {cor_pt} site:{site}", "ddg"))
    estrategias.append(("DDG Busca geral", f"{base} {cor_pt}", "ddg"))
    if cor_en and cor_en != cor_pt:
        estrategias.append(("DDG Busca geral (EN)", f"{base} {cor_en}", "ddg"))
    estrategias.append(("DDG Amazon BR", f"{base} {cor_pt} site:amazon.com.br", "ddg"))
    estrategias.append(("DDG Mercado Livre", f"{base} {cor_pt} site:mercadolivre.com.br", "ddg"))
    estrategias.append(("DDG Magazine Luiza", f"{base} {cor_pt} site:magazineluiza.com.br", "ddg"))
    if tipo:
        estrategias.append(("DDG Busca com tipo", f"{base} {tipo} {cor_pt}", "ddg"))
    estrategias.append(("Google Imagens", f"{base} {cor_pt}", "google"))
    estrategias.append(("Bing Imagens", f"{base} {cor_pt}", "bing"))
    return estrategias


def buscar_foto_cor(ddgs, doc, cor_norm, cor_display, tipo, site, alvo=FOTOS_POR_COR_ALVO, hashes_excluir=None):
    """Busca foto verificada do modelo exato NA COR exata.
    Retorna (caminhos, status, fontes): caminhos = até `alvo` imagens DISTINTAS
    [(Path, mimetype)]; status = 'ok' | 'sem_resultado' | 'falha_download' |
    'rate_limit'; fontes = títulos/origens dos candidatos aceitos."""
    marca = doc.get("marca", "")
    nome = doc.get("nome", "")
    base = f"{marca} {nome}".strip()
    tokens = [normalizar(base)]
    excluir = _excluir_automatico(normalizar(base))
    termos = termos_cor(cor_norm)
    cor_pt = termos[0]
    cor_en = termos[1] if len(termos) > 1 else None
    estrategias = gerar_estrategias_cor(doc, cor_pt, cor_en, tipo, site)

    candidatos = []
    urls_vistas = set()
    pegou_ratelimit = False
    for fonte, query, provedor in estrategias:
        if len(candidatos) >= alvo:
            break
        print(f"      🔎 [{fonte}]: {query}")
        if provedor == "google":
            resultados, limitado = _buscar_google_imagens_cor(query, tokens, excluir, termos, cor_norm)
        elif provedor == "bing":
            resultados, limitado = _buscar_bing_imagens_cor(query, tokens, excluir, termos, cor_norm)
        else:
            resultados, limitado = _executar_ddgs_filtrado_cor(ddgs, query, tokens, excluir, termos, cor_norm)
        pegou_ratelimit = pegou_ratelimit or limitado
        for r in resultados:
            if len(candidatos) >= alvo:
                break
            if _normalizar_url(r["image"]) in urls_vistas:
                continue
            urls_vistas.add(_normalizar_url(r["image"]))
            candidatos.append(r)
            print(f"      ✅ Relevante: {r['title'][:80]} ({r['source'][:60]})")
        if len(candidatos) < alvo:
            time.sleep(random.uniform(5, 8))

    fontes = [{"titulo": a["title"], "origem": a["source"]} for a in candidatos]
    if not candidatos:
        return [], ("rate_limit" if pegou_ratelimit else "sem_resultado"), fontes

    slug = slug_produto(doc)
    caminhos = []
    hashes_vistos = list(hashes_excluir or [])
    for i, a in enumerate(candidatos, 1):
        if len(caminhos) >= alvo:
            break
        url = a["image"]
        ext = ".jpg"
        if "." in url.split("?")[0]:
            possivel = Path(url.split("?")[0]).suffix.lower()
            if possivel in [".jpg", ".jpeg", ".png", ".webp"]:
                ext = possivel
        caminho = TMP_DIR / f"{slug}_{cor_norm}_{i:02d}{ext}"
        try:
            mimetype = baixar_imagem(url, caminho)
        except Exception as e:
            print(f"      ⚠ Falha ao baixar {a['title'][:60]}: {e}")
            caminho.unlink(missing_ok=True)
            continue
        h = _hash_imagem(caminho)
        if _eh_duplicata(h, hashes_vistos):
            print(f"      🔁 Imagem repetida (mesmo conteúdo) — descartada: {a['title'][:60]}")
            caminho.unlink(missing_ok=True)
            continue
        hashes_vistos.append(h)
        caminhos.append((caminho, mimetype))
        print(f"      ✅ Baixada (distinta): {len(caminhos)}/{alvo}")

    if not caminhos:
        return [], "falha_download", fontes
    return caminhos, "ok", fontes


def buscar_complemento(ddgs, doc, cor_norm, cor_display, alvo, hashes_excluir=None):
    """Busca `alvo` foto(s) extra(s) para uma cor, sem repetir conteúdo já
    presente (hashes_excluir). Se ddgs for None, abre um contexto próprio.
    Retorna a lista de (caminho, mimetype)."""
    if alvo <= 0:
        return []
    tipo = inferir_tipo(doc)
    site = site_oficial(doc.get("marca", ""))
    if ddgs is None:
        with DDGS() as ddgs_local:
            caminhos, _status, _fontes = buscar_foto_cor(
                ddgs_local, doc, cor_norm, cor_display, tipo, site,
                alvo=alvo, hashes_excluir=hashes_excluir)
    else:
        caminhos, _status, _fontes = buscar_foto_cor(
            ddgs, doc, cor_norm, cor_display, tipo, site,
            alvo=alvo, hashes_excluir=hashes_excluir)
    return caminhos


def _hashes_existentes(urls, slug, cor_norm):
    """Baixa as fotos que a variante já tem (Drive/Cloudinary) e devolve os
    hashes por conteúdo — best-effort: URL que não baixar é ignorada."""
    hashes = []
    for j, url in enumerate(urls, 1):
        caminho = TMP_DIR / f"{slug}_{cor_norm}_existente_{j:02d}.jpg"
        try:
            baixar_imagem(url, caminho)
            hashes.append(_hash_imagem(caminho))
        except Exception:
            pass
        finally:
            caminho.unlink(missing_ok=True)
    return hashes


def encontrar_candidatos(produtos, item):
    todos = list(produtos.find({}, {"nome": 1, "marca": 1, "modelo": 1, "imagem": 1, "galeria": 1, "variants": 1}))
    candidatos = []
    for p in todos:
        nome = normalizar(f"{p.get('marca', '')} {p.get('nome', '')} {p.get('modelo', '')}")
        if all(t in nome for t in item["match"]) and not any(
            re.search(rf"\b{re.escape(normalizar(ex))}\b", nome) for ex in item["excluir"]
        ):
            candidatos.append(p)
    return candidatos


def escolher_candidato(candidatos, auto):
    """Se houver mais de um documento com o mesmo nome, pergunta qual é o certo."""
    if len(candidatos) == 1:
        return candidatos[0], None
    print(f"   ⚠️  {len(candidatos)} candidatos no banco:")
    for j, c in enumerate(candidatos, 1):
        print(f"      [{j}] {c.get('marca', '')} {c.get('nome', '')} {c.get('modelo', '')}")
        print(f"          imagem atual: {c.get('imagem')}")
    if auto:
        print("   ⏭️  --auto: pulado (escolha manualmente depois).")
        return None, "multiplos_candidatos"
    try:
        escolha = int(input("   Digite o número do produto certo (o que está com a foto errada): ").strip())
    except (ValueError, EOFError):
        print("   ❌ Escolha inválida — pulado.")
        return None, "escolha_invalida"
    if escolha < 1 or escolha > len(candidatos):
        print(f"   ❌ Número fora da lista (1–{len(candidatos)}) — pulado.")
        return None, "escolha_invalida"
    return candidatos[escolha - 1], None


def baixar_todas_as_cores(item):
    """Baixa as fotos de todas as cores do item. Retorna
    ({cor: [(caminho, mimetype), ...]}, falhas).

    Cada cor tem até 3 fotos verificadas (lista); se uma foto falhar, a
    outra ainda vale. Se uma cor ficar sem nenhuma foto, ela fica de fora
    (e vai para o relatório) — as outras cores ainda são corrigidas.
    """
    baixadas = {}
    falhas = {}
    for cor, fotos in item["fotos_por_cor"].items():
        lista = []
        for foto in fotos:
            caminho = TMP_DIR / foto["arquivo"]
            try:
                mimetype = baixar_imagem(foto["url"], caminho)
                print(f"      ✅ {cor}: {mimetype} válido ({caminho.stat().st_size / 1024:.0f} KB)")
                lista.append((caminho, mimetype))
            except Exception as e:
                print(f"      ❌ {cor}: falha ao baixar {foto['arquivo']}: {e}")
                falhas.setdefault(cor, []).append(str(e))
        if lista:
            baixadas[cor] = lista
    return baixadas, falhas


def aplicar_teclado(produtos, drive, doc, item, baixadas, dry_run=False):
    """Sobe as fotos por cor e atualiza o documento no MongoDB.

    - imagem: mantém se for Cloudinary; senão usa a foto da cor preferida
      (branco, se houver; senão a primeira cor baixada).
    - galeria: mantém as URLs Cloudinary e soma as fotos novas (só cores vendidas).
    - variants: cada variante recebe SÓ as fotos da sua cor (até 3 distintas).
      Variante com foto Cloudinary mantém a dela. Variante cuja cor não tem
      foto verificada fica como está e vai para o relatório (não inventa foto
      de outra cor).
    """
    if dry_run:
        print("      🔍 DRY-RUN: nada enviado ao Drive/banco.")
        return {"urls_novas": [], "urls_por_cor": {}, "cores_sem_foto": [], "variants_sem_foto": []}
    pasta_id = encontrar_ou_criar_pasta(drive, item["pasta"])
    urls_por_cor = {}
    for cor, arquivos in baixadas.items():
        urls = []
        for i, (caminho, mimetype) in enumerate(arquivos, 1):
            manuais = item["fotos_por_cor"][cor]
            nome_arq = manuais[i - 1]["arquivo"] if i <= len(manuais) else caminho.name
            url_nova = enviar_e_publicar(drive, pasta_id, caminho, nome_arq, mimetype)
            urls.append(url_nova)
            print(f"      ✅ {cor} ({i}/{len(arquivos)}): {url_nova}")
        urls_por_cor[cor] = urls
    doc_atual = produtos.find_one({"_id": doc["_id"]})
    antigas = []
    if doc_atual.get("imagem"):
        antigas.append(doc_atual["imagem"])
    antigas += list(doc_atual.get("galeria") or [])
    for v in doc_atual.get("variants") or []:
        antigas += list(v.get("imagens") or [])

    # Foto principal: branco de preferência (é a cor padrão da Apple p/ esses
    # teclados); se não houver branco, a primeira cor baixada.
    cor_principal = "branco" if "branco" in urls_por_cor else next(iter(urls_por_cor), None)
    nova_imagem = doc_atual.get("imagem")
    if not eh_cloudinary(nova_imagem) and cor_principal:
        nova_imagem = urls_por_cor[cor_principal][0]

    galeria_antiga = doc_atual.get("galeria") or []
    galeria_nova = [u for u in galeria_antiga if eh_cloudinary(u)] + [u for urls in urls_por_cor.values() for u in urls]
    galeria_nova = list(dict.fromkeys(galeria_nova))

    variants_novas = []
    variants_sem_foto = []
    for v in doc_atual.get("variants") or []:
        cor_v = normalizar_cor(v.get("cor", ""))
        imgs = list(v.get("imagens") or [])
        if cor_v in urls_por_cor:
            variants_novas.append({**v, "imagens": list(urls_por_cor[cor_v])})
        elif imgs and eh_cloudinary(imgs[0]):
            variants_novas.append({**v, "imagens": imgs})
        else:
            variants_novas.append({**v, "imagens": imgs})
            variants_sem_foto.append(v.get("cor", "?") or "?")

    update = {"imagem": nova_imagem, "galeria": galeria_nova}
    if doc_atual.get("variants") is not None:
        update["variants"] = variants_novas
    produtos.update_one({"_id": doc["_id"]}, {"$set": update})
    print(f"      💾 Banco atualizado: {doc_atual.get('nome')} ✅")
    resultado = {
        "urls_antigas": sorted(set(antigas)),
        "urls_novas": [u for urls in urls_por_cor.values() for u in urls],
        "urls_por_cor": urls_por_cor,
        "cores_sem_foto": sorted(set(item["fotos_por_cor"]) - set(urls_por_cor)),
        "variants_sem_foto": sorted(set(variants_sem_foto)),
    }
    if not doc_atual.get("variants"):
        resultado["sem_variants"] = True
        print("      ⚠️  Documento sem variants — imagem/galeria atualizadas com a foto preferida; sem foto por variante.")
    if variants_sem_foto:
        print(f"      ⚠️  Variantes sem foto verificada (mantidas como estavam): {sorted(set(variants_sem_foto))}")
    return resultado


def aplicar_iphone18pro(produtos, drive, doc, dry_run=False):
    """iPhone 18 Pro: põe as fotos vermelhas (até 3) na variante Vermelho,
    mantém a Azul como está e refaz a galeria só com Azul + Vermelho (tira o
    prateado/branco, cor que não é vendida). A imagem principal do produto
    (azul, certa) não muda. Foto de cor não vendida é removida de TODOS os
    lugares — da galeria do produto E das imagens de cada variante — porque
    a página exibe as imagens da variante selecionada, não a galeria.
    """
    fotos = IPHONE_18_PRO["fotos_vermelho"]
    baixadas = []
    for foto in fotos:
        caminho = TMP_DIR / foto["arquivo"]
        try:
            mimetype = baixar_imagem(foto["url"], caminho)
            baixadas.append((caminho, mimetype, foto["arquivo"]))
        except Exception as e:
            print(f"   ❌ Falha ao baixar a foto vermelha {foto['arquivo']}: {e}")
    if not baixadas:
        return {"status": "falha_download", "erro": "nenhuma foto vermelha pôde ser baixada"}
    print(f"      ✅ vermelho: {len(baixadas)} foto(s) verificada(s)")
    # Completar até 3 fotos vermelhas: a manual (Burgundy) é a #1; as demais
    # vêm da busca, sem repetir o conteúdo da manual.
    if len(baixadas) < FOTOS_POR_COR_ALVO:
        hashes_manuais = []
        for caminho, _m, _n in baixadas:
            try:
                hashes_manuais.append(_hash_imagem(caminho))
            except Exception:
                pass
        extras = buscar_complemento(None, doc, IPHONE_18_PRO["cor_alvo"], "Vermelho",
                                    FOTOS_POR_COR_ALVO - len(baixadas), hashes_manuais)
        for caminho, mimetype in extras:
            baixadas.append((caminho, mimetype, caminho.name))
        if extras:
            print(f"      ➕ vermelho: +{len(extras)} foto(s) da busca (total {len(baixadas)}/3)")
    if dry_run:
        print("      🔍 DRY-RUN: nada enviado ao Drive/banco.")
        return {"status": "ok_dry_run", "urls_novas": [], "urls_vermelhas": [],
                "fotos_vermelho_baixadas": len(baixadas)}

    pasta_id = encontrar_ou_criar_pasta(drive, IPHONE_18_PRO["pasta"])
    urls_vermelhas = []
    for caminho, mimetype, nome_arq in baixadas:
        url_vermelha = enviar_e_publicar(drive, pasta_id, caminho, nome_arq, mimetype)
        urls_vermelhas.append(url_vermelha)
        print(f"      ✅ vermelho: {url_vermelha}")
    doc_atual = produtos.find_one({"_id": doc["_id"]})
    antigas = []
    if doc_atual.get("imagem"):
        antigas.append(doc_atual["imagem"])
    antigas += list(doc_atual.get("galeria") or [])
    for v in doc_atual.get("variants") or []:
        antigas += list(v.get("imagens") or [])

    cor_alvo = IPHONE_18_PRO["cor_alvo"]
    cor_manter = IPHONE_18_PRO["cor_manter"]
    # Foto azul conhecida (correta): a imagem principal do produto é a azul;
    # só usa a primeira imagem aceitável da variante Azul se a principal
    # não for aproveitável.
    url_azul = doc_atual.get("imagem") if eh_imagem_aceitavel(doc_atual.get("imagem")) else None
    if not url_azul:
        for v in doc_atual.get("variants") or []:
            if normalizar_cor(v.get("cor", "")) == cor_manter:
                for u in (v.get("imagens") or []):
                    if eh_imagem_aceitavel(u):
                        url_azul = u
                        break
                break
    galeria_nova = list(dict.fromkeys([u for u in [url_azul] + list(urls_vermelhas) if u]))
    # Fotos que saem da galeria (cor não vendida — ex.: o prateado) saem
    # TAMBÉM das imagens das variantes: a página do produto exibe as
    # imagens da variante selecionada, não a galeria do produto. Foi o que
    # a verificação ao vivo pós-3D achou: o prateado tinha saído da galeria
    # mas continuava nas imagens da variante Azul.
    removidas = [u for u in (doc_atual.get("galeria") or []) if u not in galeria_nova]
    variants_novas = []
    imagem_antiga_vermelho = None
    for v in doc_atual.get("variants") or []:
        cor_v = normalizar_cor(v.get("cor", ""))
        imgs = list(v.get("imagens") or [])
        if cor_v == cor_alvo:
            imagem_antiga_vermelho = imgs
            variants_novas.append({**v, "imagens": list(urls_vermelhas)})
        elif cor_v == cor_manter:
            mantidas = [u for u in imgs if u not in removidas]
            if not mantidas and url_azul:
                mantidas = [url_azul]
            variants_novas.append({**v, "imagens": mantidas})
        else:
            variants_novas.append({**v, "imagens": [u for u in imgs if u not in removidas]})
    update = {"galeria": galeria_nova}
    if doc_atual.get("variants") is not None:
        update["variants"] = variants_novas
    produtos.update_one({"_id": doc["_id"]}, {"$set": update})
    print(f"      💾 Banco atualizado: {doc_atual.get('nome')} ✅")
    if removidas:
        print(f"      🗑️  Removidas da galeria e das variantes (cor não vendida): {removidas}")
    return {
        "status": "corrigido",
        "urls_antigas": sorted(set(antigas)),
        "urls_novas": list(urls_vermelhas),
        "url_vermelha": urls_vermelhas[0],
        "urls_vermelhas": list(urls_vermelhas),
        "fotos_vermelho_baixadas": len(urls_vermelhas),
        "url_azul_mantida": url_azul,
        "urls_removidas_da_galeria": removidas,
        "imagem_antiga_variante_vermelho": imagem_antiga_vermelho,
    }


# ==================================================
# RODADA 4 — DESCOBERTA, APLICAÇÃO POR COR E REGRA DE OCULTAR
# ==================================================
def eh_imagem_aceitavel(url):
    """Uma foto existente é aceitável se está num host vivo (Drive ou
    Cloudinary), não é o placeholder do logo e não está num host morto.
    Foto errada mas viva NÃO é detectada aqui — só vendo a foto."""
    url = str(url or "")
    if not url:
        return False
    baixo = url.lower()
    if "logoescrthinny" in baixo:
        return False
    try:
        host = urlparse(url).netloc.lower()
    except Exception:
        host = ""
    if host and any(h in host for h in HOSTS_MORTOS):
        return False
    return eh_drive(url) or eh_cloudinary(url)


def motivo_imagem_principal_inaceitavel(url, check_live=True):
    """Devolve o motivo (str) se a imagem principal for inaceitável, senão
    None. Com check_live=True, testa com HEAD: 404/410 também é inaceitável;
    erro de rede/timeout devolve 'nao_verificado' (não oculta por isso)."""
    imagem = (url or "").strip()
    if not imagem:
        return "sem imagem principal"
    baixo = imagem.lower()
    if "logoescrthinny" in baixo:
        return "placeholder do logo (LogoEscrthinny.jpg)"
    try:
        host = urlparse(imagem).netloc.lower()
    except Exception:
        host = ""
    if host and any(h in host for h in HOSTS_MORTOS):
        return f"imagem morta (host {host})"
    if check_live and imagem.startswith("http"):
        try:
            r = requests.head(imagem, headers=HEADERS, timeout=8, allow_redirects=True)
            if r.status_code in (404, 410):
                return f"imagem retorna HTTP {r.status_code}"
        except requests.RequestException:
            return "nao_verificado"
    return None


def cores_do_doc(doc):
    """Cores vendidas do documento, na ordem das variantes: lista de
    (cor_normalizada, cor_como_esta_no_banco)."""
    vistas = []
    for v in (doc.get("variants") or []):
        cor_raw = (v.get("cor") or "").strip()
        if not cor_raw:
            continue
        cor_norm = normalizar_cor(cor_raw)
        if cor_norm and all(c[0] != cor_norm for c in vistas):
            vistas.append((cor_norm, cor_raw))
    return vistas


def cores_cobertas_atuais(doc):
    """Cores cujas variantes JÁ têm pelo menos uma foto aceitável no banco
    (Drive/Cloudinary, sem logo, sem host morto)."""
    cobertas = set()
    for v in (doc.get("variants") or []):
        cor_norm = normalizar_cor(v.get("cor", ""))
        if not cor_norm:
            continue
        if any(eh_imagem_aceitavel(u) for u in (v.get("imagens") or [])):
            cobertas.add(cor_norm)
    return cobertas


def cor_ja_coberta(doc, cor_norm):
    return cor_norm in cores_cobertas_atuais(doc)


def fotos_aceitaveis_cor(doc, cor_norm):
    """URLs aceitáveis já presentes na variante dessa cor (Drive/Cloudinary).
    Usado para decidir o top-up: só se busca o que falta para 3 fotos."""
    for v in (doc.get("variants") or []):
        if normalizar_cor(v.get("cor", "")) == cor_norm:
            return [u for u in (v.get("imagens") or []) if eh_imagem_aceitavel(u)]
    return []


def foto_representativa(doc_atual, cor_norm, urls_por_cor):
    """Foto que representa a cor: a primeira foto nova, senão a primeira foto
    aceitável já existente numa variante dessa cor."""
    if cor_norm in urls_por_cor and urls_por_cor[cor_norm]:
        return urls_por_cor[cor_norm][0]
    for v in (doc_atual.get("variants") or []):
        if normalizar_cor(v.get("cor", "")) == cor_norm:
            for u in (v.get("imagens") or []):
                if eh_imagem_aceitavel(u):
                    return u
    return None


def contagem_fotos_por_cor(mapa_cor_para_lista):
    """(qtd, com_menos_de_3): quantas fotos cada cor receberia e quais cores
    ficariam com menos de 3 fotos (o ideal são 3 distintas por cor). mapa:
    cor -> lista de fotos/URLs. Cores com menos de 3 fotos vão para o
    relatório — não são erro, mas o Wilquer vê que dá para completar depois."""
    qtd = {cor: len(lista) for cor, lista in mapa_cor_para_lista.items()}
    com_menos_3 = sorted(cor for cor, n in qtd.items() if n < 3)
    return qtd, com_menos_3


def aplicar_cores_doc(produtos, drive, doc, fotos_por_cor, dry_run=False, existentes_por_cor=None):
    """Sobe as fotos novas por cor e atualiza o documento no MongoDB.

    - imagem: mantém se for Cloudinary; senão usa a foto representativa da
      primeira cor (na ordem das variantes).
    - galeria: mantém as URLs Cloudinary e soma as fotos novas + as fotos
      representativas das cores já cobertas (só cores vendidas).
    - variants: cada variante recebe SÓ as fotos da sua cor. Variante cuja
      cor não tem foto verificada e não tem foto aceitável fica com
      `disponivel: false` (só a variante some; o produto continua visível).
      Variante que já estava com `disponivel: false` NÃO é reativada, mesmo
      com foto nova — reativar é manual, no admin.
    Fotos aceitáveis que a variante já tinha são mantidas e as novas
    completam até 3 por cor (nunca se descarta foto verificada).
    Retorna dict com urls_por_cor, cores_cobertas e variantes_ocultas.
    """
    if dry_run:
        return {
            "urls_por_cor": {},
            "cores_cobertas": sorted(set(fotos_por_cor) | cores_cobertas_atuais(doc)),
            "variantes_ocultas": [],
        }
    slug = slug_produto(doc)
    pasta_id = encontrar_ou_criar_pasta(drive, slug)
    urls_por_cor = {}
    for cor, arquivos in fotos_por_cor.items():
        # Mantém as fotos aceitáveis que a variante já tinha; as novas
        # completam até 3 por cor (o índice do arquivo continua do total).
        urls = list((existentes_por_cor or {}).get(cor, []))
        for i, (caminho, mimetype) in enumerate(arquivos, len(urls) + 1):
            nome_arq = f"{slug}_{cor}_{i:02d}{caminho.suffix}"
            url_nova = enviar_e_publicar(drive, pasta_id, caminho, nome_arq, mimetype)
            urls.append(url_nova)
            print(f"      ✅ {cor}: {url_nova}")
        urls_por_cor[cor] = urls

    doc_atual = produtos.find_one({"_id": doc["_id"]})
    antigas = []
    if doc_atual.get("imagem"):
        antigas.append(doc_atual["imagem"])
    antigas += list(doc_atual.get("galeria") or [])
    for v in doc_atual.get("variants") or []:
        antigas += list(v.get("imagens") or [])

    ordem = cores_do_doc(doc_atual)
    cobertas = cores_cobertas_atuais(doc_atual) | set(urls_por_cor)

    nova_imagem = doc_atual.get("imagem")
    if not eh_cloudinary(nova_imagem):
        for cor_norm, _disp in ordem:
            rep = foto_representativa(doc_atual, cor_norm, urls_por_cor)
            if rep:
                nova_imagem = rep
                break

    galeria_nova = [u for u in (doc_atual.get("galeria") or []) if eh_cloudinary(u)]
    for cor_norm, _disp in ordem:
        rep = foto_representativa(doc_atual, cor_norm, urls_por_cor)
        if rep and rep not in galeria_nova:
            galeria_nova.append(rep)
        for u in urls_por_cor.get(cor_norm, []):
            if u not in galeria_nova:
                galeria_nova.append(u)
    galeria_nova = list(dict.fromkeys(galeria_nova))

    # Fotos que saem da galeria (não representam nenhuma cor vendida — ex.:
    # o prateado do iPhone 18 Pro) saem TAMBÉM das imagens das variantes: a
    # página do produto exibe as imagens da variante selecionada, não a
    # galeria. URLs do Cloudinary nunca entram aqui (a galeria as mantém).
    removidas = [u for u in (doc_atual.get("galeria") or []) if u not in galeria_nova]

    variants_novas = []
    variantes_ocultas = []
    for v in (doc_atual.get("variants") or []):
        cor_v = normalizar_cor(v.get("cor", ""))
        imgs = list(v.get("imagens") or [])
        ja_oculta = v.get("disponivel") is False
        if cor_v in urls_por_cor:
            nv = {**v, "imagens": list(urls_por_cor[cor_v])}
            if ja_oculta:
                nv["disponivel"] = False  # nunca reativar
            variants_novas.append(nv)
        elif any(eh_imagem_aceitavel(u) for u in imgs):
            mantidas = [u for u in imgs if u not in removidas]
            if not mantidas:
                mantidas = [u for u in imgs if eh_imagem_aceitavel(u)][:1]
            variants_novas.append({**v, "imagens": mantidas})
        else:
            nv = {**v, "imagens": [u for u in imgs if u not in removidas], "disponivel": False}
            variants_novas.append(nv)
            variantes_ocultas.append(v.get("cor") or "?")
            if not ja_oculta:
                print(f"      ⏸ Variante sem foto verificada — oculta: {v.get('cor') or '?'}")

    update = {"imagem": nova_imagem, "galeria": galeria_nova}
    if doc_atual.get("variants") is not None:
        update["variants"] = variants_novas
    produtos.update_one({"_id": doc["_id"]}, {"$set": update})
    print(f"      💾 Banco atualizado: {doc_atual.get('nome')} ✅")
    if removidas:
        print(f"      🗑️  Removidas da galeria e das variantes (cor não vendida): {removidas}")
    return {
        "urls_antigas": sorted(set(antigas)),
        "urls_novas": [u for urls in urls_por_cor.values() for u in urls],
        "urls_por_cor": urls_por_cor,
        "cores_cobertas": sorted(cobertas),
        "variantes_ocultas": sorted(set(variantes_ocultas)),
        "urls_removidas_da_galeria_e_variantes": removidas,
    }


def ocultar_variantes_sem_foto(produtos, doc_id, dry_run=False):
    """Marca disponivel:false nas variantes cuja cor não tem foto aceitável.
    Nunca reativa: variante que já estava com disponivel:false continua
    oculta. Retorna a lista de cores (como estão no banco) ocultadas."""
    doc = produtos.find_one({"_id": doc_id})
    if doc is None:
        return []
    cobertas = cores_cobertas_atuais(doc)
    variants_novas = []
    ocultadas = []
    mudou = False
    for v in (doc.get("variants") or []):
        cor_v = normalizar_cor(v.get("cor", ""))
        if cor_v and cor_v not in cobertas and v.get("disponivel") is not False:
            variants_novas.append({**v, "disponivel": False})
            ocultadas.append(v.get("cor") or "?")
            mudou = True
        else:
            variants_novas.append({**v})
    if mudou and not dry_run and doc.get("variants") is not None:
        produtos.update_one({"_id": doc_id}, {"$set": {"variants": variants_novas}})
    if ocultadas:
        print(f"      ⏸ Variantes sem foto verificada — ocultas: {sorted(set(ocultadas))}")
    return sorted(set(ocultadas))


def avaliar_e_aplicar_ocultar(produtos, doc_id, dry_run=False, cores_extras=None):
    """Regra do Wilquer (10/12/2026): depois de tentar corrigir o produto,
    se ele terminar sem nenhuma imagem aceitável, marca `disponivel: false`
    (o produto some do catálogo e vai para revisão manual no admin).
    Condição: (nenhuma cor com foto verificada) OU (imagem principal
    placeholder/morta). Em dry-run, só relata o que ocultaria (não escreve).
    cores_extras: cores que SERIAM cobertas (fotos que seriam subidas no
    dry-run) — contam como cobertas na avaliação. Nunca reativa nada:
    produto que já estava com `disponivel: false` não é tocado.
    Retorna (ocultou, motivo)."""
    doc = produtos.find_one({"_id": doc_id})
    if doc is None:
        return False, None
    if doc.get("disponivel") is False:
        return False, "ja_oculto"
    cobertas = cores_cobertas_atuais(doc) | set(cores_extras or [])
    motivo_main = motivo_imagem_principal_inaceitavel(doc.get("imagem") or "", check_live=True)
    motivos = []
    if not cobertas:
        motivos.append("nenhuma cor com foto verificada")
    if motivo_main and motivo_main != "nao_verificado":
        motivos.append(f"imagem principal: {motivo_main}")
    if not motivos:
        return False, None
    motivo = "; ".join(motivos)
    if dry_run:
        print(f"      🔍 DRY-RUN: ocultaria o produto ({motivo})")
        return True, motivo
    produtos.update_one({"_id": doc_id}, {"$set": {"disponivel": False}})
    print(f"      ⏸ Produto oculto para revisão manual ({motivo})")
    return True, motivo


def descobrir_com_cores(produtos):
    """Todos os documentos que têm variantes com cor (campo variants[].cor).
    A lista vem do banco na hora da execução — nada é inventado."""
    todos = list(produtos.find(
        {},
        {"nome": 1, "marca": 1, "modelo": 1, "categoria": 1,
         "imagem": 1, "galeria": 1, "variants": 1, "disponivel": 1},
    ))
    com_cores = [d for d in todos if cores_do_doc(d)]
    return com_cores


def carregar_relatorio():
    if not RELATORIO.exists():
        return {"rodada": "4b-cores-3fotos", "data": "2026-12-10", "itens": [],
                "ocultos_para_revisao": [], "observacoes_sem_alteracao": OBSERVACOES_SEM_ALTERACAO}
    try:
        dados = json.loads(RELATORIO.read_text(encoding="utf-8"))
        dados.setdefault("itens", [])
        dados.setdefault("ocultos_para_revisao", [])
        dados.setdefault("observacoes_sem_alteracao", OBSERVACOES_SEM_ALTERACAO)
        return dados
    except Exception:
        print(f"   ⚠️  Relatório existente ilegível ({RELATORIO}) — começando um novo (o antigo não foi apagado).")
        return {"rodada": "4b-cores-3fotos", "data": "2026-12-10", "itens": [],
                "ocultos_para_revisao": [], "observacoes_sem_alteracao": OBSERVACOES_SEM_ALTERACAO}


def salvar_relatorio(relatorio):
    """Recalcula o resumo e os ocultos a partir dos itens e salva."""
    itens = relatorio.get("itens", [])
    ocultos = [i for i in itens if i.get("oculto")]
    relatorio["ocultos_para_revisao"] = [
        {"produto": i.get("produto"), "id": i.get("id"), "motivo": i.get("motivo_oculto"),
         "cores": i.get("cores")}
        for i in ocultos
    ]
    contagem = {}
    for i in itens:
        contagem[i.get("status", "?")] = contagem.get(i.get("status", "?"), 0) + 1
    relatorio["resumo"] = {
        "total_produtos_no_relatorio": len(itens),
        "por_status": contagem,
        "ocultos_para_revisao": len(ocultos),
        "cores_com_menos_de_3_fotos": sum(len(i.get("cores_com_menos_de_3_fotos", [])) for i in itens),
    }
    RELATORIO.write_text(json.dumps(relatorio, indent=2, ensure_ascii=False), encoding="utf-8")


def registrar_item(relatorio, entrada):
    """Atualiza (por _id) ou adiciona a entrada do produto e salva."""
    itens = relatorio.setdefault("itens", [])
    _id = entrada.get("id")
    for j, antigo in enumerate(itens):
        if antigo.get("id") == _id:
            itens[j] = entrada
            break
    else:
        itens.append(entrada)
    salvar_relatorio(relatorio)


def main():
    parser = argparse.ArgumentParser(description="Rodada 4b — 3 fotos por cor em TODOS os produtos com cores.")
    parser.add_argument("--dry-run", action="store_true", help="Só mostra o que trocaria/ocultaria, sem tocar no Drive/banco.")
    parser.add_argument("--auto", action="store_true", help="Não pergunta nada: pula se houver mais de um candidato.")
    parser.add_argument("--marca", action="append", default=[], help="Só produtos desta marca (pode repetir ou usar vírgula: --marca Apple,Xiaomi).")
    parser.add_argument("--limite", type=int, default=0, help="Processa no máximo N produtos (0 = sem limite).")
    args = parser.parse_args()

    marcas_filtro = set()
    for m in args.marca:
        for parte in m.split(","):
            if parte.strip():
                marcas_filtro.add(normalizar(parte))

    print("=" * 60)
    print("🔧 RODADA 4b — CORES (3 FOTOS POR COR): TODOS OS PRODUTOS COM VARIANTES DE COR" + (" (DRY-RUN)" if args.dry_run else ""))
    if marcas_filtro:
        print(f"Filtro de marca: {sorted(marcas_filtro)}")
    if args.limite:
        print(f"Limite desta execução: {args.limite} produto(s)")
    print("=" * 60)

    produtos = conectar_mongo()
    drive = None if args.dry_run else conectar_drive()
    TMP_DIR.mkdir(exist_ok=True)
    relatorio = carregar_relatorio()
    indice = {i.get("id"): i for i in relatorio.get("itens", []) if i.get("id")}

    total_ok = total_pulado = total_oculto = 0
    sem_resultado_seguidos = 0
    processados_ids = set()

    # ---------- FASE 1 — entradas manuais verificadas da 3D ----------
    print("\n— FASE 1: entradas manuais da 3D (8 teclados + iPhone 18 Pro) —")
    for i, item in enumerate(MANUAL, 1):
        print(f"\n[manual {i}/{len(MANUAL)}] 📦 {item['nome']}")
        entrada = {"produto": item["nome"], "origem": "manual_3d",
                   "fotos_por_cor": {c: [f2["url"] for f2 in fotos] for c, fotos in item["fotos_por_cor"].items()}}
        candidatos = encontrar_candidatos(produtos, item)
        if not candidatos:
            print("   ⚠️  Nenhum documento no banco.")
            entrada.update({"status": "sem_banco", "id": None})
            relatorio["itens"].append(entrada)
            salvar_relatorio(relatorio)
            total_pulado += 1
            continue
        doc, erro = escolher_candidato(candidatos, args.auto)
        if erro:
            entrada.update({"status": erro, "id": None,
                            "candidatos": [c.get("nome") for c in candidatos]})
            relatorio["itens"].append(entrada)
            salvar_relatorio(relatorio)
            total_pulado += 1
            continue
        doc_id = str(doc["_id"])
        processados_ids.add(doc_id)
        entrada["id"] = doc_id
        entrada["cores"] = [c for c, _d in cores_do_doc(doc)]
        entrada["cores_no_banco"] = [d for _n, d in cores_do_doc(doc)]
        existente = indice.get(doc_id)
        if existente and existente.get("status") in STATUS_TERMINAIS:
            print(f"   ⏭ Já {existente.get('status')} no relatório — pulado.")
            total_pulado += 1
            continue
        print(f"   🎯 Alvo: {doc.get('marca', '')} {doc.get('nome', '')}")
        baixadas, falhas = baixar_todas_as_cores(item)
        # Completar até 3 fotos por cor: a manual é a #1 (verificada na 3D);
        # as demais vêm da busca, sem repetir o conteúdo da manual.
        if baixadas:
            for cor in list(baixadas):
                hashes_manuais = []
                for caminho, _m in baixadas[cor]:
                    try:
                        hashes_manuais.append(_hash_imagem(caminho))
                    except Exception:
                        pass
                extras = buscar_complemento(None, doc, normalizar_cor(cor), cor,
                                            FOTOS_POR_COR_ALVO - len(baixadas[cor]),
                                            hashes_manuais)
                if extras:
                    baixadas[cor] = list(baixadas[cor]) + extras
                    print(f"      ➕ {cor}: +{len(extras)} foto(s) da busca (total {len(baixadas[cor])}/3)")
        if args.dry_run:
            for cor, arquivos in sorted(baixadas.items()):
                print(f"      🔍 DRY-RUN: cor {cor} receberia {len(arquivos)} foto(s)")
        if not baixadas:
            print("   ❌ Nenhuma cor pôde ser baixada — pulado.")
            entrada.update({"status": "falha_download", "falhas": falhas})
            registrar_item(relatorio, entrada)
            total_pulado += 1
            continue
        resultado = aplicar_teclado(produtos, drive, doc, item, baixadas, dry_run=args.dry_run)
        entrada.update(resultado)
        entrada["falhas_download"] = falhas
        if args.dry_run:
            cores_com_foto = sorted(baixadas)
            cores_sem = sorted(set(item["fotos_por_cor"]) - set(baixadas))
        else:
            cores_com_foto = sorted(resultado.get("urls_por_cor", {}))
            cores_sem = resultado.get("cores_sem_foto", [])
        variantes_ocultas = ocultar_variantes_sem_foto(produtos, doc["_id"], dry_run=args.dry_run)
        mapa_fotos = baixadas if args.dry_run else resultado.get("urls_por_cor", {})
        qtd_fotos, com_menos_3 = contagem_fotos_por_cor(mapa_fotos)
        entrada["cores_corrigidas"] = cores_com_foto
        entrada["cores_sem_foto"] = cores_sem
        entrada["variantes_ocultas"] = variantes_ocultas
        entrada["fotos_por_cor_qtd"] = qtd_fotos
        entrada["cores_com_menos_de_3_fotos"] = com_menos_3
        ocultou, motivo = avaliar_e_aplicar_ocultar(
            produtos, doc["_id"], dry_run=args.dry_run,
            cores_extras=set(cores_com_foto))
        entrada["oculto"] = ocultou
        entrada["motivo_oculto"] = motivo
        entrada["status"] = ("oculto_para_revisao_manual" if ocultou
                             else "ok_dry_run" if args.dry_run else "corrigido")
        registrar_item(relatorio, entrada)
        total_oculto += 1 if ocultou else 0
        total_ok += 1
        time.sleep(random.uniform(3, 6))

    # iPhone 18 Pro (manual, por _id)
    print(f"\n[manual {len(MANUAL) + 1}/{len(MANUAL) + 1}] 📦 {IPHONE_18_PRO['nome']} (Vermelho)")
    entrada = {"produto": IPHONE_18_PRO["nome"], "origem": "manual_3d",
               "id": IPHONE_18_PRO["id"],
               "fotos_vermelho": [f["url"] for f in IPHONE_18_PRO["fotos_vermelho"]]}
    doc = None
    try:
        doc = produtos.find_one({"_id": ObjectId(IPHONE_18_PRO["id"])})
    except Exception as e:
        print(f"   ⚠️  ID inválido para ObjectId: {e}")
    if not doc:
        print("   ⚠️  Não achado pelo ID — tentando por nome...")
        candidatos = encontrar_candidatos(produtos, IPHONE_18_PRO)
        if candidatos:
            doc, erro = escolher_candidato(candidatos, args.auto)
            if erro:
                entrada.update({"status": erro, "candidatos": [c.get("nome") for c in candidatos]})
                relatorio["itens"].append(entrada)
                salvar_relatorio(relatorio)
                total_pulado += 1
                doc = None
    if doc:
        doc_id = str(doc["_id"])
        processados_ids.add(doc_id)
        entrada["id"] = doc_id
        existente = indice.get(doc_id)
        if existente and existente.get("status") in STATUS_TERMINAIS:
            print(f"   ⏭ Já {existente.get('status')} no relatório — pulado.")
            total_pulado += 1
        else:
            print(f"   🎯 Alvo: {doc.get('marca', '')} {doc.get('nome', '')}")
            resultado = aplicar_iphone18pro(produtos, drive, doc, dry_run=args.dry_run)
            entrada.update(resultado)
            entrada["cores_corrigidas"] = ["vermelho"] if resultado.get("status") in ("corrigido", "ok_dry_run") else []
            entrada["cores_sem_foto"] = [] if resultado.get("status") in ("corrigido", "ok_dry_run") else ["vermelho"]
            entrada["variantes_ocultas"] = ocultar_variantes_sem_foto(produtos, doc["_id"], dry_run=args.dry_run)
            n_verm = resultado.get("fotos_vermelho_baixadas", 0)
            entrada["fotos_por_cor_qtd"] = {"vermelho": n_verm}
            entrada["cores_com_menos_de_3_fotos"] = ["vermelho"] if n_verm < 3 else []
            ocultou, motivo = avaliar_e_aplicar_ocultar(
                produtos, doc["_id"], dry_run=args.dry_run,
                cores_extras={"vermelho"} if resultado.get("status") in ("corrigido", "ok_dry_run") else set())
            entrada["oculto"] = ocultou
            entrada["motivo_oculto"] = motivo
            if resultado.get("status") in ("corrigido", "ok_dry_run"):
                entrada["status"] = "oculto_para_revisao_manual" if ocultou else resultado["status"]
                total_ok += 1
            else:
                entrada["status"] = resultado.get("status", "falha_download")
                total_pulado += 1
            total_oculto += 1 if ocultou else 0
            registrar_item(relatorio, entrada)

    # ---------- FASE 2 — descoberta: todos os produtos com cores ----------
    print("\n— FASE 2: descoberta de produtos com cores no banco —")
    todos_com_cores = descobrir_com_cores(produtos)
    print(f"   Documentos com variantes de cor: {len(todos_com_cores)}")
    # contagem de nomes duplicados (só observação — nada é fundido/apagado)
    contagem_nomes = {}
    for d in todos_com_cores:
        chave_nome = normalizar(f"{d.get('marca', '')} {d.get('nome', '')}")
        contagem_nomes[chave_nome] = contagem_nomes.get(chave_nome, 0) + 1

    fila = []
    for d in todos_com_cores:
        _id = str(d["_id"])
        if _id in processados_ids:
            continue
        existente = indice.get(_id)
        if existente and existente.get("status") in STATUS_TERMINAIS:
            continue
        if d.get("disponivel") is False:
            registrar_item(relatorio, {
                "produto": d.get("nome"), "id": _id, "marca": d.get("marca"),
                "origem": "descoberta", "cores": [c for c, _d in cores_do_doc(d)],
                "status": "ja_oculto", "oculto": True,
                "motivo_oculto": "já estava com disponivel=false (ocultado antes — não tocado)",
            })
            total_pulado += 1
            continue
        if marcas_filtro and normalizar(d.get("marca", "")) not in marcas_filtro:
            continue
        fila.append(d)
    fila.sort(key=lambda d: (normalizar(d.get("marca", "")), normalizar(d.get("nome", ""))))
    if args.limite:
        fila = fila[:args.limite]
    print(f"   Na fila desta execução: {len(fila)} produto(s)")

    parar_por_ratelimit = False
    with DDGS() as ddgs:
        for idx, doc in enumerate(fila, 1):
            if parar_por_ratelimit:
                break
            nome = doc.get("nome") or "(sem nome)"
            _id = str(doc["_id"])
            cores = cores_do_doc(doc)
            print(f"\n[{idx}/{len(fila)}] 📦 {doc.get('marca', '')} {nome} — cores: {[c for _n, c in cores]}")
            entrada = {"produto": nome, "id": _id, "marca": doc.get("marca"),
                       "origem": "descoberta", "cores": [c for _n, c in cores],
                       "cores_no_banco": [d for _n, d in cores]}
            chave_nome = normalizar(f"{doc.get('marca', '')} {doc.get('nome', '')}")
            if contagem_nomes.get(chave_nome, 0) > 1:
                entrada["documentos_duplicados_mesmo_nome"] = contagem_nomes[chave_nome]
                print(f"   📝 Nome com {contagem_nomes[chave_nome]} documentos no banco (nada fundido/apagado).")

            tipo = inferir_tipo(doc)
            site = site_oficial(doc.get("marca", ""))
            fotos_por_cor = {}
            existentes_por_cor = {}
            cores_sem_foto = []
            fontes_por_cor = {}
            for cor_norm, cor_display in cores:
                ja_tem = fotos_aceitaveis_cor(doc, cor_norm)
                if len(ja_tem) >= FOTOS_POR_COR_ALVO:
                    print(f"   ⏭ Cor {cor_display}: variante já tem {len(ja_tem)} foto(s) aceitável(is) — pulada.")
                    continue
                print(f"   🎨 Cor: {cor_display}" + (f" (já tem {len(ja_tem)} foto(s) — buscando {FOTOS_POR_COR_ALVO - len(ja_tem)})" if ja_tem else ""))
                hashes_existentes = _hashes_existentes(ja_tem, slug_produto(doc), cor_norm)
                caminhos, status_cor, fontes = buscar_foto_cor(ddgs, doc, cor_norm, cor_display, tipo, site,
                                                                alvo=FOTOS_POR_COR_ALVO - len(ja_tem),
                                                                hashes_excluir=hashes_existentes)
                fontes_por_cor[cor_display] = fontes
                if status_cor == "ok":
                    fotos_por_cor[cor_norm] = caminhos
                    existentes_por_cor[cor_norm] = ja_tem
                    print(f"   📸 Cor {cor_display}: {len(caminhos)} foto(s) distinta(s) verificada(s)")
                    sem_resultado_seguidos = 0
                elif status_cor == "rate_limit":
                    print("   ⏳ Rate-limit nos buscadores.")
                    sem_resultado_seguidos += 1
                    cores_sem_foto.append(cor_display)
                    if sem_resultado_seguidos >= 3:
                        print("\n⛔ Os buscadores bloquearam as pesquisas 3 vezes seguidas (rate-limit).")
                        print("   Parando aqui para não queimar o resto da lista. Rode o script de novo")
                        print("   mais tarde — os produtos já corrigidos serão pulados automaticamente.")
                        entrada.update({"status": "parado_rate_limit", "cores_sem_foto": cores_sem_foto,
                                        "fontes_por_cor": fontes_por_cor})
                        registrar_item(relatorio, entrada)
                        parar_por_ratelimit = True
                        break
                    print("   ⏳ Aguardando 60s antes da próxima cor...\n")
                    time.sleep(60)
                else:
                    print(f"   ❌ Cor {cor_display} sem foto verificada ({status_cor}) — pulada.")
                    cores_sem_foto.append(cor_display)
                    sem_resultado_seguidos = 0
            if parar_por_ratelimit:
                break

            if args.dry_run:
                mapa_final = {c: list(existentes_por_cor.get(c, [])) + list(fotos_por_cor.get(c, []))
                              for c in set(existentes_por_cor) | set(fotos_por_cor)}
                qtd_fotos, com_menos_3 = contagem_fotos_por_cor(mapa_final)
                print(f"      🔍 DRY-RUN: fotos por cor: {qtd_fotos}" + (f" — com menos de 3 fotos: {com_menos_3}" if com_menos_3 else ""))
                ocultaria, motivo = avaliar_e_aplicar_ocultar(
                    produtos, doc["_id"], dry_run=True, cores_extras=set(fotos_por_cor))
                entrada.update({
                    "status": "oculto_para_revisao_manual" if ocultaria else "dry_run_ok",
                    "cores_corrigidas": sorted(fotos_por_cor),
                    "cores_sem_foto": sorted(set(cores_sem_foto)),
                    "variantes_ocultas": sorted(set(cores_sem_foto)),
                    "fotos_por_cor_qtd": qtd_fotos,
                    "cores_com_menos_de_3_fotos": com_menos_3,
                    "fontes_por_cor": fontes_por_cor,
                    "oculto": ocultaria, "motivo_oculto": motivo,
                })
                registrar_item(relatorio, entrada)
                total_oculto += 1 if ocultaria else 0
                total_ok += 1
                time.sleep(random.uniform(8, 14))
                continue

            resultado = aplicar_cores_doc(produtos, drive, doc, fotos_por_cor, dry_run=False, existentes_por_cor=existentes_por_cor)
            ocultou, motivo = avaliar_e_aplicar_ocultar(produtos, doc["_id"], dry_run=False)
            qtd_fotos, com_menos_3 = contagem_fotos_por_cor(resultado.get("urls_por_cor", {}))
            entrada.update(resultado)
            entrada.update({
                "cores_corrigidas": sorted(fotos_por_cor),
                "cores_sem_foto": sorted(set(cores_sem_foto)),
                "fontes_por_cor": fontes_por_cor,
                "fotos_por_cor_qtd": qtd_fotos,
                "cores_com_menos_de_3_fotos": com_menos_3,
                "oculto": ocultou, "motivo_oculto": motivo,
                "status": "oculto_para_revisao_manual" if ocultou else "corrigido",
            })
            registrar_item(relatorio, entrada)
            total_oculto += 1 if ocultou else 0
            total_ok += 1
            time.sleep(random.uniform(8, 14))

    salvar_relatorio(relatorio)
    print("\n" + "=" * 60)
    print("✅ CONCLUÍDO!")
    print(f"   Corrigidos (ou ok no dry-run): {total_ok}")
    print(f"   Pulados: {total_pulado}")
    print(f"   Ocultos para revisão manual: {total_oculto}")
    print(f"   Cores com menos de 3 fotos (ideal: 3): {relatorio.get('resumo', {}).get('cores_com_menos_de_3_fotos', 0)}")
    ocultos = relatorio.get("ocultos_para_revisao", [])
    if ocultos:
        print("   📝 Revisão manual (admin > catálogo) — reativar é manual:")
        for o in ocultos:
            print(f"      - {o.get('produto')} — {o.get('motivo')}")
    for obs in OBSERVACOES_SEM_ALTERACAO:
        print(f"   📝 {obs}")
    print(f"   📄 Relatório salvo em: {RELATORIO}")
    print("=" * 60)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\n⏹ Interrompido pelo usuário — o relatório já salvo permite retomar depois.")
    except Exception as e:
        print(f"\n❌ Erro fatal: {e}")
        import traceback
        traceback.print_exc()
