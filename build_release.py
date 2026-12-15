import os
import shutil
import zipfile
import rjsmin
import rcssmin

DIST_DIR = "dist"
ARCHIVE_NAME = "utmka-yandex-v1.0.0.zip"


def build():
    # 1. Очищаем старую папку сборки и старый архив, если они существуют
    if os.path.exists(DIST_DIR):
        shutil.rmtree(DIST_DIR)
    if os.path.exists(ARCHIVE_NAME):
        os.remove(ARCHIVE_NAME)

    os.makedirs(DIST_DIR, exist_ok=True)

    # 2. Копируем неизменяемые файлы (manifest.json, popup.html и папку icons)
    shutil.copy2("manifest.json", os.path.join(DIST_DIR, "manifest.json"))
    shutil.copy2("popup.html", os.path.join(DIST_DIR, "popup.html"))
    shutil.copytree("icons", os.path.join(DIST_DIR, "icons"))

    # 3. Минифицируем popup.js (удаляем комментарии, переносы строк и лишние пробелы)
    with open("popup.js", "r", encoding="utf-8") as f:
        raw_js = f.read()
    min_js = rjsmin.jsmin(raw_js)
    with open(os.path.join(DIST_DIR, "popup.js"), "w", encoding="utf-8") as f:
        f.write(min_js)

    # 4. Минифицируем style.css
    with open("style.css", "r", encoding="utf-8") as f:
        raw_css = f.read()
    min_css = rcssmin.cssmin(raw_css)
    with open(os.path.join(DIST_DIR, "style.css"), "w", encoding="utf-8") as f:
        f.write(min_css)

    # 5. Упаковываем содержимое dist/ в ZIP-архив (без вложенной корневой папки dist)
    with zipfile.ZipFile(ARCHIVE_NAME, "w", zipfile.ZIP_DEFLATED) as zf:
        for root, _, files in os.walk(DIST_DIR):
            for file in files:
                full_path = os.path.join(root, file)
                rel_path = os.path.relpath(full_path, DIST_DIR)
                zf.write(full_path, rel_path)

    # 6. Удаляем временную папку dist/
    shutil.rmtree(DIST_DIR)

    size_kb = round(os.path.getsize(ARCHIVE_NAME) / 1024, 2)
    print(f"Сборка успешно завершена: {ARCHIVE_NAME} ({size_kb} КБ)")


if __name__ == "__main__":
    build()