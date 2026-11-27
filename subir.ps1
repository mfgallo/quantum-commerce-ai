# Sobe o backend (Flask, http://127.0.0.1:5010) e o frontend (Vite, http://localhost:8080) do mesmo repositório.
#
# Uso, a partir da raiz do projeto:
#   .\subir.ps1               # sobe API + frontend (o frontend abre em outra janela)
#   .\subir.ps1 -ApenasApi    # sobe só a API
#
# Se o PowerShell bloquear a execução:
#   powershell -ExecutionPolicy Bypass -File .\subir.ps1

param(
    [switch]$ApenasApi
)

$ErrorActionPreference = "Stop"
$Raiz = $PSScriptRoot
$Python = Join-Path $Raiz ".venv\Scripts\python.exe"
$Front = Join-Path $Raiz "frontend"
$Chunks = Join-Path $Raiz "quantum_support\data\chunks.json"

# O Python da .venv é obrigatório: o global não tem as dependências.
if (-not (Test-Path $Python)) {
    Write-Error "Não achei $Python. Crie a venv e instale: python -m venv .venv; .\.venv\Scripts\pip install -r requirements.txt"
}

# Sem .env o modelo não responde (OPENAI_API_KEY).
if (-not (Test-Path (Join-Path $Raiz ".env"))) {
    Write-Warning ".env não encontrado: os chamados vão falhar sem OPENAI_API_KEY."
}

# Sem chunks a busca não tem o que consultar.
if (-not (Test-Path $Chunks)) {
    Write-Host "chunks.json ausente: gerando (ingest.py)..." -ForegroundColor Yellow
    & $Python (Join-Path $Raiz "quantum_support\ingest.py")
}

# Frontend em outra janela; o proxy do Vite encaminha /api para o Flask.
if (-not $ApenasApi) {
    if (-not (Test-Path (Join-Path $Front "node_modules"))) {
        Write-Host "Instalando dependências do frontend..." -ForegroundColor Yellow
        Push-Location $Front
        try { npm install } finally { Pop-Location }
    }
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$Front'; npm run dev"
}

# Evita erro de acentuação no console do Windows.
$env:PYTHONIOENCODING = "utf-8"

Write-Host "API em http://127.0.0.1:5010  |  Frontend em http://localhost:8080  (Ctrl+C para parar a API)" -ForegroundColor Green
Set-Location $Raiz
& $Python (Join-Path $Raiz "quantum_support\app.py")
