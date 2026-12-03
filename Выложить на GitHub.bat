@echo off
chcp 65001 >nul
cd /d "%~dp0"
set REPO=orcs-and-lumber
set USER=Saik2323
set URL=https://github.com/%USER%/%REPO%
set PAGES=https://%USER%.github.io/%REPO%/

echo ============================================================
echo   Публикация «Орки и рубка» на GitHub Pages
echo ============================================================
echo.
echo Шаг 1. Сейчас откроется страница создания репозитория.
echo   Имя: %REPO%
echo   Видимость: Public
echo   НЕ ставьте галочки README / .gitignore / license.
echo   Нажмите "Create repository", вернитесь в это окно и нажмите Enter.
echo.
start "" "https://github.com/new?name=%REPO%&visibility=public"
pause >nul

echo.
echo Шаг 2. Отправляю файлы на GitHub...
echo   (если откроется окно входа в GitHub — войдите, это разово)
echo.
git push -u origin main
if errorlevel 1 (
  echo.
  echo Не получилось отправить файлы.
  echo Проверьте: репозиторий %REPO% создан и вы вошли в GitHub в браузере.
  pause
  exit /b 1
)

echo.
echo Файлы на GitHub. Шаг 3. Включаю сайт.
echo   Откроется Settings -^> Pages.
echo   Выберите Source: GitHub Actions.
echo.
start "" "%URL%/settings/pages"
pause >nul

echo.
echo Шаг 4. Открываю вкладку Actions.
echo   Если сборка не стартовала сама: выберите "Pages" слева и нажмите
echo   "Re-run all jobs". Через 1-2 минуты сайт будет готов.
echo.
start "" "%URL%/actions"
pause >nul

echo.
echo ============================================================
echo   Готово. Ссылка для друга:
echo   %PAGES%
echo ============================================================
pause
