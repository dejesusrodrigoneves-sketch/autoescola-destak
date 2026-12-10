
@echo off
title Inicializador do Projeto Destak

:: Captura a pasta onde este BAT está localizado
set "ROOT=%~dp0"

echo Iniciando servidores do projeto...

:: Terminal 1 - Frontend / Raiz
start "DESTAK - FRONTEND" cmd /k "cd /d "%ROOT%" && pnpm dev"

:: Terminal 2 - API
start "DESTAK - API" cmd /k "cd /d "%ROOT%apps\api" && pnpm --filter @destak/api dev"

echo.
echo Os dois terminais foram iniciados!
exit
