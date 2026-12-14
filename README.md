# CloudCart

CloudCart is a small e-commerce application for practicing operations on a React storefront and four Node.js applications. Shoppers can register, sign in, browse the catalog, manage a cart, place orders, and view order history. Administrators can manage products and advance order status through the API.

## Architecture

```mermaid
flowchart LR
    Browser[React storefront · 3000] -->|REST and bearer JWT| Gateway[API Gateway · 8080]
    Gateway -->|accounts| User[User Service · 4001]
    Gateway -->|catalog| Product[Product Service · 4002]
    Gateway -->|orders| Order[Order Service · 4003]
    Order -->|HTTP stock reservation and release| Product
    User --> Users[(users_db)]
    Product --> Products[(products_db)]
    Order --> Orders[(orders_db)]
```

| App | Directory | Default port | Responsibility |
| --- | --- | ---: | --- |
| Storefront | `frontend` | 3000 | React and Vite shopping UI |
| API Gateway | `api-gateway` | 8080 | REST routing, CORS, JWT checks, timeouts, request IDs |
| User Service | `services/user-service` | 4001 | Registration, bcrypt password hashing, JWT issuance, profiles |
| Product Service | `services/product-service` | 4002 | Catalog, admin mutations, stock reservations |
| Order Service | `services/order-service` | 4003 | Checkout, price snapshots, order history and status |

All four backends use Express, Pino JSON logs on stdout, and prom-client metrics. The three data services use Mongoose and explicitly select their database. The browser calls the gateway. Order Service calls Product Service over HTTP using a separate internal token. Each app has its own manifest, lockfile, environment example, and test command.

## Run locally

Use Node.js **22.12 or newer** (Node.js 24 recommended), npm, a running MongoDB **7.0 or newer** instance, and five terminal sessions. A single local MongoDB instance can host all three databases. MongoDB creates each database when its service first writes to it. For authenticated connections, give each service an account with permissions on its own database and put its connection string in `MONGODB_URI`.

From `cloudcart/`, install dependencies with the included lockfiles.

```sh
npm ci --prefix frontend
npm ci --prefix api-gateway
npm ci --prefix services/user-service
npm ci --prefix services/product-service
npm ci --prefix services/order-service
```

Copy each app’s `.env.example` to `.env` in the same directory. Run the following command twice to generate two independent local secrets.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Set `JWT_SECRET` to the same first value in the four backends. Set `INTERNAL_API_TOKEN` to the same second value in Product Service and Order Service. The examples contain local ports and URLs. Change them together if your local addresses differ.

| App | Environment variables |
| --- | --- |
| Frontend | `FRONTEND_PORT`, `VITE_API_BASE_URL` |
| API Gateway | `PORT`, `JWT_SECRET`, `USER_SERVICE_URL`, `PRODUCT_SERVICE_URL`, `ORDER_SERVICE_URL`, `CORS_ORIGINS`, `UPSTREAM_TIMEOUT_MS`, `READINESS_TIMEOUT_MS`, `LOG_LEVEL`, `SHUTDOWN_TIMEOUT_MS` |
| User Service | `PORT`, `MONGODB_URI`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `LOG_LEVEL`, `SHUTDOWN_TIMEOUT_MS`, `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` |
| Product Service | `PORT`, `MONGODB_URI`, `JWT_SECRET`, `INTERNAL_API_TOKEN`, `LOG_LEVEL`, `SHUTDOWN_TIMEOUT_MS` |
| Order Service | `PORT`, `MONGODB_URI`, `JWT_SECRET`, `INTERNAL_API_TOKEN`, `PRODUCT_SERVICE_URL`, `UPSTREAM_TIMEOUT_MS`, `LOG_LEVEL`, `SHUTDOWN_TIMEOUT_MS` |

Seed the example catalog once, then start each application in its own terminal from `cloudcart/`.

```sh
npm run seed:products --prefix services/product-service

npm start --prefix services/user-service
npm start --prefix services/product-service
npm start --prefix services/order-service
npm start --prefix api-gateway
npm start --prefix frontend
```

Open [CloudCart on localhost](http://localhost:3000). Create a shopper account on the site, or use the registration example below. To create a development admin, set `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` in the User Service `.env`, run `npm run seed:admin --prefix services/user-service`, and sign in with that email and password. Use a fresh email that has never been registered as a shopper. See the [local development guide](docs/local-development.md) for a walkthrough and PowerShell setup commands.

## API and probing

Every backend serves `GET /health`, `GET /ready`, and `GET /metrics`. In a Bash-compatible terminal, run the following from the same machine as the apps.

```bash
for port in 8080 4001 4002 4003; do
  for path in health ready metrics; do
    printf '\n--- %s/%s ---\n' "$port" "$path"
    curl -sS -i "http://localhost:$port/$path"
  done
done
```

The API uses JSON for request and response bodies. The following commands use the gateway and require a seeded catalog. Change the example email before registering again.

```bash
GATEWAY=http://localhost:8080
curl -sS -X POST "$GATEWAY/api/users/register" \
  -H 'Content-Type: application/json' \
  -d '{"name":"Dev Shopper","email":"shopper@example.test","password":"sample-dev-only-17"}'

TOKEN=$(curl -fsS -X POST "$GATEWAY/api/users/login" \
  -H 'Content-Type: application/json' \
  -d '{"email":"shopper@example.test","password":"sample-dev-only-17"}' \
  | node -pe "JSON.parse(require('node:fs').readFileSync(0,'utf8')).token")

curl -sS "$GATEWAY/api/users/me" -H "Authorization: Bearer $TOKEN"
curl -sS "$GATEWAY/api/products?page=1&limit=20"

PRODUCT_ID=$(curl -fsS "$GATEWAY/api/products?limit=1" \
  | node -pe "JSON.parse(require('node:fs').readFileSync(0,'utf8')).products[0].id")

curl -sS -X POST "$GATEWAY/api/orders" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d "{\"items\":[{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}]}"

curl -sS "$GATEWAY/api/orders" -H "Authorization: Bearer $TOKEN"
```

Registration and login return `{ "user": { "id": "…", "name": "Dev Shopper", "email": "shopper@example.test", "role": "customer" }, "token": "…" }`. Catalog entries contain `id`, `name`, `description`, `priceCents`, and `inventory`. Order prices and totals use USD cents.

An example `201` from `POST /api/orders` looks like this.

```json
{
  "order": {
    "id": "651000000000000000000201",
    "items": [
      { "productId": "651000000000000000000001", "name": "Cloud Wireless Headphones", "unitPriceCents": 8900, "quantity": 1 }
    ],
    "totalCents": 8900,
    "status": "placed",
    "createdAt": "2026-12-06T10:30:00.000Z",
    "updatedAt": "2026-12-06T10:30:00.000Z"
  }
}
```

| Access | Gateway routes |
| --- | --- |
| Public | `POST /api/users/register`, `POST /api/users/login`, `GET /api/products`, `GET /api/products/:id` |
| Signed in | `GET /api/users/me`, `POST /api/orders`, `GET /api/orders`, `GET /api/orders/:id` for the owner or an administrator |
| Administrator | `POST /api/products`, `PATCH /api/products/:id`, `DELETE /api/products/:id`, `PATCH /api/orders/:id/status` |

The [API reference](docs/api-documentation.md) lists every route, shows request and response bodies, and includes direct service and admin curl commands. The [configuration reference](docs/configuration.md) covers defaults and validation. The [architecture guide](docs/architecture.md) describes readiness, metrics, and checkout failure behavior.

## Tests and build

```sh
npm test --prefix frontend
npm test --prefix api-gateway
npm test --prefix services/user-service
npm test --prefix services/product-service
npm test --prefix services/order-service
npm run build --prefix frontend
```

The Jest and Supertest backend suites exercise HTTP behavior using injected persistence where needed and simulated downstream HTTP endpoints. They run without MongoDB. The frontend build writes `frontend/dist/`. The CommonJS backends run directly with Node.js.

## Application limits

- Stock updates are atomic per product. Checkout spans separate databases. A timeout, failed stock release, concurrent admin inventory edit, or interrupted checkout can require manual reconciliation. Check order history before retrying an ambiguous checkout.
- Catalog prices use USD cents. The storefront places orders without payment, shipping calculations, or email delivery. Administrative actions use the API.
- The storefront stores the cart in the browser. It keeps an active login in the current browser tab’s session. Access tokens expire and require signing in again.
