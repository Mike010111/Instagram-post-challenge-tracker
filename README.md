# Instagram Content Tracker

Веб-приложение для отслеживания прогресса контент-челленджа в Instagram: количество постов, подписчиков и оставшийся объём контента до годовой цели.

Личный pet-проект, сделанный для отслеживания статистики Instagram-аккаунта. Разработан с акцентом на экономию бесплатных лимитов внешнего API и устойчивость к "холодному старту" бесплатного хостинга.

Demo: https://marta-challenge.onrender.com

## Стек технологий

| Слой | Технология |
|---|---|
| Backend | Java 21, Spring Boot 4, Maven |
| Frontend | HTML, CSS, JavaScript (vanilla) |
| Данные из Instagram | Apify (Instagram Scraper Actor) |
| Персистентное хранилище | Upstash (Redis, serverless) |
| Хостинг | GitHub Pages (фронтенд), Render (free tier, Docker — API) |

## Архитектура: трёхуровневое кэширование

Ключевая инженерная задача проекта — получать актуальные данные из Instagram, не расходуя бесплатный лимит запросов Apify, и при этом корректно работать на Render free tier, который "засыпает" после 5 минут простоя (то есть in-memory кэш периодически обнуляется).

Решение — цепочка из трёх уровней:

1. **In-memory кэш** — самый быстрый уровень. Если данные в оперативной памяти сервера свежие, они отдаются мгновенно без единого внешнего запроса.
2. **Upstash Redis** — переживает "засыпание" Render. При пробуждении сервера сначала проверяется Redis: если там данные ещё актуальны, они подгружаются в память и отдаются клиенту — без обращения к Apify.
3. **Apify** — вызывается только тогда, когда данных нет ни в памяти, ни в Redis, либо они устарели. Свежие данные записываются одновременно в память, в Redis и отдаются на фронтенд.

```
Запрос → In-memory кэш свежий? ──да──→ Ответ клиенту
              │ нет
              ▼
        Redis свежий? ──да──→ Загрузить в память → Ответ клиенту
              │ нет
              ▼
      Запрос к Apify → Обновить память и Redis → Ответ клиенту
```

Такой подход держит расход лимита Apify под контролем и обеспечивает быстрый и стабильный отклик независимо от состояния Render.

## Фронтенд и бэкенд раздельно

Статический фронтенд из папки `frontend/` публикуется на GitHub Pages, а Spring-приложение на Render отдаёт только API. Страница открывается сразу, даже пока бесплатный инстанс Render просыпается. Если ответ не пришёл за 5 секунд, на странице появляется подсказка, что сервер просыпается.

- Адрес API фронтенд берёт из `frontend/config.js`. При деплое workflow `.github/workflows/pages.yml` генерирует этот файл из repository variable `API_BASE_URL`.
- Бэкенд разрешает CORS-запросы к `/api/**` только с origin из `FRONTEND_ORIGINS`.
- `GET /` на бэкенде редиректит на `FRONTEND_URL`, чтобы старая ссылка на Render продолжала работать.

## Структура проекта

```
├── src/main/java/com/challenge/tracker/
│   ├── config/       # настройки из переменных окружения, HTTP-клиенты, часы
│   ├── instagram/    # клиент Apify
│   ├── cache/        # клиент Upstash Redis и двухуровневый кэш (память + Redis)
│   ├── metrics/      # расчёт метрик челленджа и логика обновления
│   └── web/          # REST-контроллеры, обработка ошибок
├── src/main/resources/application.yml
├── src/test/java/    # тесты
├── frontend/         # фронтенд для GitHub Pages: index.html, 404.html, config.js, styles.css, script.js, images/
├── .github/workflows/pages.yml   # деплой фронтенда на GitHub Pages
├── pom.xml
├── mvnw, mvnw.cmd    # Maven Wrapper
└── Dockerfile
```

## Переменные окружения

Создайте `.env` в корне проекта (пример — `.env.example`):

| Переменная | Назначение |
|---|---|
| `PORT` | порт запуска сервера (по умолчанию 3000) |
| `ADMIN_SECRET_NAME` | секрет для принудительного обновления данных |
| `APIFY_API_TOKEN` | токен доступа к Apify |
| `UPSTASH_REDIS_REST_URL` | URL Redis-хранилища Upstash |
| `UPSTASH_REDIS_REST_TOKEN` | токен доступа к Upstash |
| `INSTAGRAM_USERNAME` | отслеживаемый аккаунт |
| `CHALLENGE_YEAR` | год челленджа (по умолчанию текущий) |
| `START_OF_YEAR_POSTS` | количество постов на начало года |
| `START_OF_YEAR_FOLLOWERS` | количество подписчиков на начало года |
| `YEAR_GOAL_POSTS` | целевое количество постов за год (по умолчанию 300) |
| `OWNER_NAME` | имя в поздравлении после выполнения цели (по умолчанию «Чемпион») |
| `MAX_FORCED_UPDATES` | лимит принудительных обновлений в сутки (по умолчанию 15) |
| `FRONTEND_ORIGINS` | origin фронтенда для CORS через запятую — только схема и хост, без пути: `https://username.github.io`, а не `https://username.github.io/repo-name` |
| `FRONTEND_URL` | полный адрес сайта на GitHub Pages, на него редиректит `GET /` (необязательная) |

Приложение осознанно **не запускается**, если обязательные переменные не заданы — это защита от случайного деплоя с недействительными или заглушечными секретами.

## Установка и запуск

Нужна Java 21. Maven ставить не обязательно — в проекте есть Maven Wrapper.

```bash
git clone <repo-url>
cd <project-folder>
set -a && source .env && set +a
./mvnw spring-boot:run
```

API будет доступно на `http://localhost:3000` (или на порту из PORT).

Фронтенд запускается любым статическим сервером из папки `frontend/` на порту 5500, например расширением Live Server в VS Code или так:

```bash
cd frontend
python3 -m http.server 5500
```

Локальный `frontend/config.js` смотрит на `http://localhost:3000`, а `FRONTEND_ORIGINS=http://localhost:5500` разрешает такие запросы.

Сборка и тесты:

```bash
./mvnw verify
```

### Docker

У Render нет нативной среды для Java, поэтому API деплоится через `Dockerfile` (папка `frontend/` в образ не попадает):

```bash
docker build -t instagram-content-tracker .
docker run --env-file .env -p 3000:3000 instagram-content-tracker
```

### GitHub Pages

1. Settings → Pages → Source: **GitHub Actions**.
2. Settings → Secrets and variables → Actions → Variables: создать `API_BASE_URL` с адресом бэкенда на Render, например `https://marta-challenge.onrender.com`.
3. Workflow запускается при push в `main` с изменениями в `frontend/` или вручную во вкладке Actions.
