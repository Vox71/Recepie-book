# Развёртывание Recepie-book

Инструкция описывает запуск проекта с нуля через Docker Compose. Для локальной разработки
без контейнеров есть отдельный раздел ниже.

## 1. Что нужно

- Docker Engine 24+ и Docker Compose v2;
- `git`, `curl`;
- `openssl` или `python3` — для генерации секретов;
- свободные порты `3000` (frontend), `8000` (API), `8080` (Swagger), `5432` (PostgreSQL);
- 4 ГБ RAM и 20 ГБ свободного места.

Для локального запуска без Docker дополнительно нужны Python 3.11+ и Node.js 22+.

## 2. Быстрый запуск

Из корня репозитория:

```bash
./deploy.sh --no-data
```

Скрипт создаст `.env` из `.env.example`, сгенерирует `JWT_SECRET` и `FLASK_SECRET_KEY`,
соберёт образы, поднимет контейнеры и дождётся ответа `/ready`.

Проверка:

```bash
curl http://localhost:8000/health
curl http://localhost:8000/ready
```

Откройте <http://localhost:3000>. Сначала зарегистрируйтесь или используйте демо-пользователя
после импорта данных.

## 3. Запуск с демо-данными

Полный демонстрационный стенд:

```bash
./deploy.sh --limit 2000 --enrich 100 --model --vkusvill --demo-user
```

Что делают флаги:

- `--limit 2000` — импортировать до 2000 рецептов;
- `--enrich 100` — догрузить шаги, время и фото для 100 рецептов (нужна сеть);
- `--model` — собрать TF-IDF-артефакт рекомендаций;
- `--vkusvill` — включить публичный MCP ВкусВилла;
- `--demo-user` — создать демо-аккаунт и напечатать его логин и пароль.

Если в `backend/data/povarenok` нет датасета, скрипт импортирует тестовую выборку из 12 рецептов.
Для полного датасета положите его в `backend/data/povarenok` или скачайте:

```bash
./deploy.sh --download --limit 2000 --enrich 100 --model --vkusvill --demo-user
```

Для `--download` нужны `KAGGLE_USERNAME` и `KAGGLE_KEY` в `.env`. Сырые данные и
производные ML-артефакты в репозиторий не коммитятся.

Если стек уже запущен, повторный импорт можно выполнить без пересборки:

```bash
./deploy.sh --no-build --limit 2000 --enrich 100 --model --vkusvill --demo-user
```

## 4. Ручной запуск через Docker Compose

```bash
cp .env.example .env
# Впишите JWT_SECRET и FLASK_SECRET_KEY. Быстрый способ:
python3 -c "import secrets; print(secrets.token_hex(32))"
docker compose up -d --build
```

`JWT_SECRET` обязателен: без него `docker-compose.yml` не даст запустить backend.
После старта:

```bash
docker compose ps
docker compose logs -f backend
```

Импорт каталога в уже запущенный стек:

```bash
docker compose exec backend bash scripts/seed_demo.sh
```

Скрипт применяет миграции, импортирует каталог и печатает число рецептов. Параметры:

```bash
# конкретный файл и лимит
docker compose exec backend bash scripts/seed_demo.sh data/povarenok 2000

# с обогащением и сборкой модели
docker compose exec -e ENRICH=100 -e BUILD_MODEL=1 backend bash scripts/seed_demo.sh
```

Перезапуск только backend после изменения `.env`:

```bash
docker compose up -d --force-recreate backend
```

Остановка без потери базы:

```bash
docker compose down
```

`docker compose down -v` и `./deploy.sh --reset` удаляют том PostgreSQL. Используйте их только
если данные действительно нужно сбросить.

## 5. Локальная разработка без Docker

### PostgreSQL

```bash
docker compose up -d db
```

### Backend

```bash
cd backend
python3.11 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env
```

В `backend/.env` задайте как минимум:

```env
DATABASE_URL=postgresql://postgres:changeme@localhost:5432/mydatabase
JWT_SECRET=dev-secret-change-me
AUTO_INIT_SCHEMA=true
```

Запуск:

```bash
python -m app.migrate
python main.py
```

API будет доступен на <http://localhost:8000>.

### Frontend

```bash
cd frontend
npm ci
npm run dev
```

Frontend откроется на <http://localhost:3000>. Адрес API задаётся `VITE_API_URL`, по умолчанию
`http://localhost:8000`. Если API развёрнут не на `localhost`, задайте переменную до запуска:

```bash
VITE_API_URL=http://192.168.1.10:8000 npm run dev
```

## 6. Проверка после развёртывания

1. `GET http://localhost:8000/health` возвращает `{"status":"ok"}`.
2. `GET http://localhost:8000/ready` подтверждает доступность базы.
3. Frontend открывается на <http://localhost:3000>.
4. Регистрация и вход работают; после импорта виден каталог рецептов.
5. Swagger UI открывается на <http://localhost:8080>.
6. Для ВкусВилла при включённом флаге кнопка корзины на рекомендациях и карточке рецепта
   возвращает ссылку; при выключенном флаге API отвечает `503`.

## 7. Тесты

Backend-тесты с базой используют отдельную тестовую БД, чтобы не очищать рабочие данные:

```bash
docker compose exec db psql -U postgres -c 'CREATE DATABASE recipes_test;'
cd backend
source .venv/bin/activate
TEST_DATABASE_URL=postgresql://postgres:changeme@localhost:5432/recipes_test \
DATABASE_URL=postgresql://postgres:changeme@localhost:5432/recipes_test \
JWT_SECRET=test \
python -m pytest
```

Если тестовая БД уже существует, команду `CREATE DATABASE` можно пропустить. Без
`TEST_DATABASE_URL` часть тестов будет пропущена.

Frontend:

```bash
cd frontend
npm ci
npm run test:coverage
npm run typecheck
npm run lint
npm run format:check
npm run build
```

## 8. Основные переменные окружения

Полный список — в `.env.example` и `backend/.env.example`.

| Переменная | Назначение |
|---|---|
| `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_PORT` | PostgreSQL для Docker Compose |
| `DATABASE_URL` | DSN для локального backend |
| `JWT_SECRET` | подпись JWT; обязателен для Docker |
| `FLASK_SECRET_KEY` | секрет Flask; рекомендуется задать |
| `CORS_ORIGINS` | разрешённый origin frontend |
| `AUTO_INIT_SCHEMA` | применить `schema.sql` при старте |
| `LEGACY_API_ENABLED` | включить старые маршруты; по умолчанию `false` |
| `VITE_API_URL` | адрес API для фронтенда |
| `SMART_RECOMMENDATIONS_ENABLED` | включить TF-IDF + KNN |
| `SMART_RECOMMENDATIONS_ARTIFACT` | путь к артефакту модели |
| `VKUSVILL_MCP_ENABLED` | включить корзину ВкусВилла; по умолчанию `false` |
| `VKUSVILL_MCP_URL`, `VKUSVILL_MCP_TIMEOUT` | адрес и таймаут MCP |

## 9. Частые проблемы

- **`JWT_SECRET is required`** — создайте `.env` из `.env.example` и заполните `JWT_SECRET`.
  `./deploy.sh` делает это сам.
- **Backend не становится `ready`** — смотрите `docker compose logs --tail=100 backend db`;
  проверьте, что PostgreSQL здоров и порт `5432` не занят.
- **Порты заняты** — измените `FRONTEND_PORT`, `BACKEND_PORT`, `SWAGGER_PORT` или `DB_PORT`
  в `.env` и перезапустите стек.
- **Пустой каталог рецептов** — выполните импорт: `docker compose exec backend bash
  scripts/seed_demo.sh` или запустите `./deploy.sh` с параметрами импорта.
- **Корзина ВкусВилла отвечает `503`** — проверьте `VKUSVILL_MCP_ENABLED=true` и пересоздайте
  backend. `502` означает, что внешний MCP не ответил или вернул ошибку.
- **Не работает smart-режим** — соберите артефакт через `./deploy.sh --model` или
  `bash backend/scripts/build_model.sh` и включите `SMART_RECOMMENDATIONS_ENABLED=true`.

## 10. Обновление проекта

```bash
git pull
docker compose up -d --build
docker compose exec backend python -m app.migrate
```

После изменения зависимостей пересоберите соответствующий образ. После изменения схемы БД
всегда применяйте миграции; один `AUTO_INIT_SCHEMA` не обновляет существующие таблицы.
