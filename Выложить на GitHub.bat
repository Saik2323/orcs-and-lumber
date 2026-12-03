@echo off
chcp 65001 >nul
cd /d "%~dp0"
set REPO=orcs-and-lumber
set USER=Saik2323
set URL=https://github.com/%USER%/%REPO%
set PAGES=https://%USER%.github.io/%REPO%/

echo ============================================================
echo   Публикация игры «Орки и рубка» на GitHub Pages
echo ============================================================
echo.
echo Шаг 1. Сейчас откроется страница создания репозитория.
echo   Имя: %REPO%
echo   Видимость: Public
echo   Галочки README, .gitignore и license НЕ ставить.
echo   Нажмите "Create repository", вернитесь в это окно и нажмите Enter.
echo.
start "" "https://github.com/new?name=%REPO%&visibility=public"
pause >nul

echo.
echo Шаг 2. Отправляю файлы на GitHub.
echo   Если откроется окно входа в GitHub, войдите один раз.
echo.
git push -u origin main
if errorlevel 1 (
  echo.
  echo Отправить не удалось.
  echo Проверьте, что репозиторий %REPO% создан и вы вошли в GitHub.
  pause
  exit /b 1
)

echo.
echo Файлы на GitHub. Шаг 3. Включаю сайт.
echo   Откроется Settings -^> Pages: выберите Source: GitHub Actions.
echo.
start "" "%URL%/settings/pages"
pause >nul

echo.
echo Шаг 4. Откроется вкладка Actions.
echo   Если сборка не стартовала, выберите Pages слева и нажмите Re-run all jobs.
echo.
start "" "%URL%/actions"
pause >nul

echo.
echo ============================================================
echo   Ссылка для друга:
echo   %PAGES%
echo ============================================================
pause
