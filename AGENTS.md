# AGENTS.md — контекст Recepie-book для разработчика и AI-агента

Этот файл описывает проект, его фактическое состояние и правила работы. Новый участник или
AI-агент должен сначала прочитать `README.md` и `docs/DEPLOYMENT.md`, затем этот файл.

## 1. Что это за проект

Recepie-book — веб-приложение для готовки из продуктов, которые уже есть дома. Пользователь
ведёт холодильник, ищет рецепты, получает рекомендации, сохраняет избранное, ставит оценки,
запускает таймеры, создаёт свои рецепты и собирает корзину недостающих продуктов во ВкусВилле.

Стек:

- backend: Python 3.11, Flask, psycopg2, PostgreSQL 15, PyJWT, gunicorn;
- frontend: React 19, TypeScript, Vite, React Router, CSS Modules;
- ML: TF-IDF по лемам + KNN; SBERT опционально;
- инфраструктура: Docker Compose, nginx, Swagger UI, GitHub Actions.

Проект находится в состоянии рабочего MVP. Материалы учебных практик и спринтов из репозитория
удалены намеренно; не восстанавливайте их и не добавляйте новые отчёты по практикам.

## 2. Быстрые команды

Полная инструкция — [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

```bash
# запуск и импорт демо-данных
./deploy.sh --limit 2000 --enrich 100 --model --vkusvill --demo-user

# только поднять стек без данных
./deploy.sh --no-data

# backend-тесты (нужна отдельная БД)
cd backend
TEST_DATABASE_URL=postgresql://postgres:changeme@localhost:5432/recipes_test \
DATABASE_URL=postgresql://postgres:changeme@localhost:5432/recipes_test \
JWT_SECRET=test \
python -m pytest

# frontend
cd frontend
npm ci
npm run test:coverage
npm run typecheck
npm run lint
npm run format:check
npm run build
```

Если меняется API, обязательно обновите `openapi.yaml` в том же изменении. Его проверяет
`backend/tests/test_openapi_contract.py`.

## 3. Архитектура и поток данных

Каталог:

```text
backend/app/
  api/            HTTP-слой: blueprints по областям
  services/       бизнес-логика и оркестрация
  models/         SQL и работа с таблицами
  ml/             TF-IDF, KNN, аллергены, оценка качества
  importer/       импорт Povarenok
  integrations/   MCP-клиент ВкусВилла
  schema.sql      схема новой БД
  config.py       настройки из окружения
backend/migrations/  миграции существующей БД
frontend/src/
  pages/          экраны
  components/     UI, рецепт, холодильник, layout
  api/            клиент API и типы
  auth/           работа с JWT
openapi.yaml      контракт API
docs/DEPLOYMENT.md
```

Поток запроса: React → Flask API (JWT, лимиты, CORS) → сервисы → модели/Database → PostgreSQL.
Импортёр читает датасет Povarenok и страницы рецептов; ML-модуль строит рекомендации по
холодильнику, аллергиям и оценкам. Интеграция с ВкусВиллом вынесена за порт `ProductCatalog`;
конкретный адаптер — `VkusvillClient`.

База: 13 таблиц. Источник истины — `backend/app/schema.sql` и миграции в
`backend/migrations/`. Для существующей базы используйте `python -m app.migrate`; один
`AUTO_INIT_SCHEMA` не добавляет новые колонки в старую схему. Не вводите новые таблицы без
миграции и тестов.

## 4. ВкусВилл

Интеграция выключена по умолчанию: `VKUSVILL_MCP_ENABLED=false`.

- адрес по умолчанию: `https://mcp.vkusvill.ru/mcp`;
- протокол: JSON-RPC 2.0 поверх HTTPS, заголовок `MCP-Protocol-Version: 2024-11-05`;
- сессии и пользовательской авторизации нет;
- используются только `vkusvill_products_search` и `vkusvill_cart_link_create`;
- поиск: `q`, `page=1`, `limit` 1–10, `sort=popularity`;
- корзина: `products: [{id, q}]`, 1–100 позиций;
- в Recepie-book: не более 10 ингредиентов за запрос, кэш поиска 10 минут, таймаут MCP 10 секунд;
- ошибки MCP отдаются API как `502`, выключенная интеграция — `503`;
- повторных попыток, circuit breaker и идемпотентности корзины нет;
- пользователь получает share-ссылку и сам открывает корзину; заказ, оплата и доставка остаются
  на стороне ВкусВилла.

Не добавляйте персональные сценарии ВкусВилла (история заказов, персональные скидки, наличие по
адресу) без отдельной задачи и авторизации. Текущие тесты не ходят в сеть: MCP подменяется
фейком.

## 5. ML и данные

- Базовый режим рекомендаций работает без ML-артефакта.
- Smart-режим включается `SMART_RECOMMENDATIONS_ENABLED=true`; модель — TF-IDF по лемам + KNN.
- Артефакт по умолчанию — `backend/app/ml/artifacts/v1.json`; его нет в репозитории.
- Сборка: `./deploy.sh --model` или `cd backend && bash scripts/build_model.sh`.
- `EMBEDDINGS_ENABLED=true` включает SBERT, если установлены ML-зависимости.
- Сырой датасет Povarenok и производные артефакты не коммитятся: лицензия датасета не указана.
- Демо-выборка: `backend/tests/data/povarenok_sample.json`; полный датасет — в
  `backend/data/povarenok` (локально).

## 6. Безопасность и ограничения MVP

- JWT живёт в `localStorage`; для публичного продакшена стоит перейти на httpOnly-cookie + CSRF.
- `LEGACY_API_ENABLED=false` по умолчанию. Старые многопользовательские маршруты
  (`/fridge_items`, `/delete_expired_products`, `/user_preferences`, публичные мутации
  `/recipes`) отключены; не включайте их без причины.
- `user_id` всегда берётся из JWT, а не из тела запроса.
- SQL — только параметризованный. Секреты — только в `.env`; `.env` не коммитится.
- Лимитер запросов и кэш поиска ВкусВилла находятся в памяти процесса. При нескольких воркерах
  для общего состояния нужен внешний store (например, Redis).
- Пароль и JWT не логируются. Не добавляйте в логи персональные данные.
- Для production задайте `JWT_SECRET`, `FLASK_SECRET_KEY`, `CORS_ORIGINS`, `TRUST_PROXY_HEADERS`
  только за доверенным reverse proxy.

## 7. Правила изменений

- Одна задача — одна ветка — один PR. Ветки: `feat/...`, `fix/...`, `chore/...`, `docs/...`.
- Следуйте `CONTRIBUTION.md`: слоистая архитектура, параметризованный SQL, миграции, тесты,
  обновление `openapi.yaml`, Conventional Commits.
- Не удаляйте `.env`, `backend/data/povarenok`, `backend/app/ml/artifacts` и пользовательские
  данные без явного разрешения.
- После изменения кода запускайте релевантные тесты; после изменения API — контрактные тесты.
- Не перезапускайте уже работающий пользовательский стек без необходимости: сначала уточните,
  можно ли его трогать.
- В `docs/` держите только актуальные инженерные документы; новые отчёты по практикам и
  спринтам сюда не добавляются.

## 8. Полезные файлы

- `README.md` — обзор и быстрый старт.
- `docs/DEPLOYMENT.md` — развёртывание, импорт данных, тесты, troubleshooting.
- `CONTRIBUTION.md` — правила кода, БД, API, тестов и PR.
- `openapi.yaml` — контракт API.
- `backend/app/schema.sql`, `backend/migrations/` — схема и миграции.
- `backend/app/integrations/vkusvill.py` — фактический MCP-клиент.
- `backend/app/services/cart_service.py` — сценарий корзины.
- `backend/app/ml/` — рекомендации и оценка качества.
