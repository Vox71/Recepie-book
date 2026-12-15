# Recepie Book

Веб-приложение для готовки из того, что уже есть дома: пользователь ведёт холодильник,
получает рецепты, отмечает любимые блюда, запускает таймеры и собирает корзину недостающих
продуктов во ВкусВилле.

Проект собран как MVP: один Flask API, React SPA и PostgreSQL. Каталог рецептов
импортируется из датасета Povarenok, рекомендации работают на TF-IDF + KNN, внешняя
интеграция — официальный MCP-сервер ВкусВилла.

## Что умеет

- регистрация и вход, JWT на 12 часов, владелец данных берётся только из токена;
- холодильник с продуктами и сроками годности, подсказки по просроченным продуктам;
- поиск по названию и ингредиентам, избранное;
- рекомендации по холодильнику, аллергиям и оценкам: базовое ранжирование или ML-модуль;
- карточка рецепта: порции, шаги, КБЖУ, оценка «нравится / не подходит», таймеры;
- корзина ВкусВилла: недостающие ингредиенты, количество упаковок и ссылка на корзину;
- свои рецепты с ингредиентами в граммах; они видны в поиске и работают в рекомендациях;
- редактирование аллергий и предпочтений на `/preferences`.

## Стек

| Часть | Технологии |
|---|---|
| Backend | Python 3.11, Flask, psycopg2, PostgreSQL 15, PyJWT, gunicorn |
| Frontend | React 19, TypeScript, Vite, React Router, CSS Modules |
| ML | TF-IDF по лемам, KNN, словарь аллергенов; SBERT опционально |
| Инфраструктура | Docker Compose, GitHub Actions, Swagger UI, `openapi.yaml` |

## Быстрый старт в Docker

```bash
cp .env.example .env
# обязательно замените JWT_SECRET и FLASK_SECRET_KEY
docker compose up --build
```

Сервисы:

- frontend — <http://localhost:3000> (production-сборка Vite, раздаётся nginx);
- API — <http://localhost:8000>, проверки `/health` и `/ready`;
- Swagger UI — <http://localhost:8080>.

После запуска откройте `/register`, создайте аккаунт и войдите. Новый пользователь увидит
пустой холодильник и пустой каталог — данные нужно импортировать.

### Развёртывание одной командой

```bash
./deploy.sh --limit 2000 --enrich 100 --model --vkusvill --demo-user
```

Скрипт сам создаёт `.env` при необходимости, генерирует `JWT_SECRET`, собирает и поднимает
контейнеры, ждёт `/ready`, импортирует рецепты, по флагам обогащает их, собирает TF-IDF и
создаёт демо-пользователя. Пароль демо-пользователя печатается один раз.

Полезные флаги:

- `--download` — скачать датасет с Kaggle (нужны `KAGGLE_USERNAME` и `KAGGLE_KEY` в `.env`);
- `--dataset PATH` — свой файл внутри `backend/`;
- `--no-data` — только поднять приложение;
- `--no-build` — не пересобирать образы;
- `--reset` — удалить контейнеры и том базы перед запуском (данные пропадут).

Полный список: `./deploy.sh --help`.

### Демо-данные

```bash
# 2000 рецептов из backend/data/povarenok; если каталога нет — 12 тестовых
docker compose exec backend bash scripts/seed_demo.sh

# свой файл и лимит
docker compose exec backend bash scripts/seed_demo.sh tests/data/povarenok_sample.json 12
```

Скрипт сам применяет миграции, импортирует каталог и печатает количество рецептов в базе.
Для шагов, времени и фото добавьте `ENRICH=100` (нужна сеть или локальный кэш страниц):

```bash
docker compose exec -e ENRICH=100 backend bash scripts/seed_demo.sh
```

Для smart-режима добавьте `BUILD_MODEL=1`:

```bash
docker compose exec -e BUILD_MODEL=1 backend bash scripts/seed_demo.sh
```

Если датасета нет, скачайте его с Kaggle (нужны `KAGGLE_USERNAME` и `KAGGLE_KEY`):
`python -m app.importer --download --destination data/povarenok`. Сырые данные в репозиторий
не коммитятся.

### ВкусВилл

Интеграция выключена по умолчанию. Для демо:

```env
VKUSVILL_MCP_ENABLED=true
VKUSVILL_MCP_URL=https://mcp.vkusvill.ru/mcp
VKUSVILL_MCP_TIMEOUT=10
```

Переменные уже прокинуты в `docker-compose.yml`, после изменения `.env` пересоздайте backend:
`docker compose up -d --force-recreate backend`. Без подключения аккаунта ВкусВилла работают поиск товаров и ссылка на
корзину; персональные скидки и наличие по адресу не подключены.

## Локальный запуск

Нужны Python 3.11+, Node 22+ и PostgreSQL. Базу можно поднять отдельно:

```bash
docker compose up -d db
```

### Backend

```bash
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env          # DATABASE_URL, JWT_SECRET, CORS_ORIGINS
python -m app.migrate         # схема и миграции для существующей базы
python main.py                # http://localhost:8000
```

### Frontend

```bash
cd frontend
npm ci
npm run dev                   # http://localhost:3000
```

Порт 3000 совпадает с `CORS_ORIGINS` в `.env.example`. Адрес API задаётся `VITE_API_URL`,
по умолчанию — `http://localhost:8000`.

## Конфигурация

Корневой `.env` использует Docker Compose; `backend/.env.example` — шаблон для локального
запуска. Основные переменные:

| Переменная | Назначение |
|---|---|
| `DATABASE_URL` | DSN PostgreSQL для локального backend |
| `VITE_API_URL` | адрес API, вшивается в frontend при сборке Docker-образа |
| `JWT_SECRET` | подпись токенов; обязателен для Docker, без него compose не стартует |
| `CORS_ORIGINS` | разрешённый origin фронтенда |
| `AUTO_INIT_SCHEMA` | применить `schema.sql` при старте |
| `EMBEDDINGS_ENABLED` | включить SBERT, если установлены ML-зависимости |
| `SMART_RECOMMENDATIONS_ENABLED` | включить TF-IDF + KNN вместо базового ранжирования |
| `SMART_RECOMMENDATIONS_ARTIFACT` | путь к артефакту модели |
| `VKUSVILL_MCP_*` | адрес, таймаут и флаг интеграции |
| `RATE_LIMIT_*` | лимит запросов на login/register, каталог, рекомендации, корзину и легаси-маршруты |
| `MAX_CONTENT_LENGTH` | максимальный размер тела запроса в байтах; по умолчанию 1 МиБ |
| `LEGACY_API_ENABLED` | включает старые многопользовательские маршруты; по умолчанию `false` |
| `TRUST_PROXY_HEADERS` | доверять `X-Forwarded-For`; только за своим reverse proxy |

Полный список — в `.env.example` и `backend/.env.example`.

## Структура

```text
backend/
  app/
    api/            HTTP-слой: blueprints по областям
    services/       бизнес-логика
    models/         SQL-запросы и работа с таблицами
    ml/             TF-IDF, KNN, аллергены, оценка качества
    importer/       импорт Povarenok
    integrations/   клиент MCP ВкусВилла
  migrations/       SQL-миграции
  scripts/          seed_demo.sh, build_model.sh
  tests/            pytest: API, БД, импортёр, ML
frontend/src/
  pages/            экраны приложения
  components/       UI, рецепт, холодильник, layout
  api/              клиент API и типы
  auth/             JWT в localStorage
docs/               инструкция по развёртыванию
openapi.yaml        контракт API
```

## API

Контракт — [openapi.yaml](openapi.yaml), интерактивная версия — Swagger UI. 28 путей и
39 операций: auth, рецепты, холодильник, избранное, оценки и профиль, рекомендации, таймеры,
свои рецепты, корзина, служебные `/health` и `/ready`.

Ошибки API отдают `{"error": "..."}`; коды 400/401/404/429/502/503 описаны в контракте.
Контрактные тесты сверяют маршруты, схемы и параметры пагинации с реализацией.

## Тесты и CI

```bash
# backend, нужна тестовая PostgreSQL
cd backend
export TEST_DATABASE_URL=postgresql://postgres:changeme@localhost:5432/recipes_test
export DATABASE_URL=$TEST_DATABASE_URL
export JWT_SECRET=test
python -m pytest

# frontend
cd frontend
npm run test:coverage
npm run typecheck && npm run lint && npm run format:check && npm run build
```

Текущее состояние:

- backend: **285 тестов**, покрытие **89,8 %** строк;
- frontend: **124 теста**, покрытие **90,7 %** строк и **80,79 %** ветвей;
- CI: `backend-tests.yml`, `backend-smart-recommendations-ci.yml`, `frontend-ci.yml`,
  `docker-image.yml`.

## Ограничения MVP

- старые многопользовательские маршруты (`/fridge_items`, `/delete_expired_products`,
  `/user_preferences`, `POST/PUT/DELETE /recipes`) выключены по умолчанию: они работали без
  токена и давали доступ к чужим данным. Включаются только через `LEGACY_API_ENABLED=true`
  для старых клиентов;
- лимитер запросов и кэш ВкусВилла живут в памяти процесса и не общие для нескольких воркеров;
- подключение аккаунта ВкусВилла не реализовано: недоступны персональные скидки и наличие по адресу, не больше
  10 ингредиентов за клик, количество упаковок — оценка;
- свои рецепты не поддерживают фото и пошаговые шаги; таймеры видны только на странице рецепта;
- у импортированных рецептов шаги и фото появляются только после `--enrich`; без enrich
  карточка показывает заглушку и пустые шаги;
- датасет Povarenok и производный ML-артефакт не коммитятся, потому что лицензия датасета
  не указана.

## Документация

- [Развёртывание](docs/DEPLOYMENT.md) — Docker, импорт данных, тесты и troubleshooting;
- [AGENTS.md](AGENTS.md) — контекст проекта для нового разработчика и AI-агента;
- [CONTRIBUTION.md](CONTRIBUTION.md) — правила кода, БД, API и PR;
- [openapi.yaml](openapi.yaml) — контракт API;
- [Swagger UI](http://localhost:8080) — интерактивная версия после запуска.
