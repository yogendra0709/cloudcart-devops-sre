# Application configuration

Copy the `.env.example` beside each app’s `package.json` to `.env`. Launch from the app directory or use `npm --prefix` to select the app. Backend process environment variables can override file values. The Vite development server and preview server read the frontend port from the frontend environment. Vite uses `VITE_API_BASE_URL` when it builds the client bundle. Rebuild the frontend to change the bundled gateway URL.

## Shared backend settings

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `8080`, `4001`, `4002`, `4003` | HTTP listen port for the gateway, user, product, or order app respectively. All bind to `0.0.0.0`. |
| `JWT_SECRET` | Required | Same random secret across all four backends. At least 32 bytes. |
| `LOG_LEVEL` | `info` | Pino level. Use `trace`, `debug`, `info`, `warn`, `error`, `fatal`, or `silent`. |
| `SHUTDOWN_TIMEOUT_MS` | `10000` | Time limit for draining HTTP traffic and closing application resources. |
| `MONGODB_URI` | Required for data services | Connection URI for MongoDB. The service selects `users_db`, `products_db`, or `orders_db`. Include connection options such as `authSource` if your account needs them. |

## Frontend

| Variable | Default or local example | Description |
| --- | --- | --- |
| `FRONTEND_PORT` | `3000` | Vite development and preview server port, bound to `0.0.0.0`. |
| `VITE_API_BASE_URL` | `http://localhost:8080` in the example | Gateway HTTP(S) origin reachable from a browser. Vite exposes this setting to the browser. |

## API Gateway

| Variable | Default or local example | Description |
| --- | --- | --- |
| `USER_SERVICE_URL` | `http://localhost:4001` in the example | Required User Service HTTP(S) origin. |
| `PRODUCT_SERVICE_URL` | `http://localhost:4002` in the example | Required Product Service HTTP(S) origin. |
| `ORDER_SERVICE_URL` | `http://localhost:4003` in the example | Required Order Service HTTP(S) origin. |
| `CORS_ORIGINS` | `http://localhost:3000` in the example | Required comma-separated list of allowed browser origins. |
| `UPSTREAM_TIMEOUT_MS` | `8000` | Deadline per proxied request, including reading the response body. |
| `READINESS_TIMEOUT_MS` | `2000` | Deadline per parallel upstream readiness probe. |

## User Service

| Variable | Default or local example | Description |
| --- | --- | --- |
| `JWT_EXPIRES_IN` | `1h` | Access token lifetime. |
| `ADMIN_NAME` | Set for `seed:admin` | Development admin display name. |
| `ADMIN_EMAIL` | Set for `seed:admin` | Development admin login email. |
| `ADMIN_PASSWORD` | Set for `seed:admin` | Development admin password. Use a unique local password. |

## Product and Order Services

| Variable | Default or local example | Description |
| --- | --- | --- |
| `INTERNAL_API_TOKEN` | Required by both | Same separate random secret in both services, at least 32 bytes. Order Service sends it as `X-Internal-Token`. |
| `PRODUCT_SERVICE_URL` | `http://localhost:4002` in the example | Required by Order Service for Product Service REST calls. |
| `UPSTREAM_TIMEOUT_MS` | `2000` | Order Service deadline per Product Service request. |

Use HTTP(S) origins without credentials or paths for backend URLs and CORS entries. Set the gateway timeout high enough to allow Order Service to complete its database work and, when needed, one round of stock release requests after reservations. Keep the gateway readiness timeout consistent with the Order Service readiness check.
