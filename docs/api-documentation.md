# CloudCart API

Browser clients use the API Gateway at `http://localhost:8080`. Each `/api/...` path has the same method and request body at the gateway and its owning service. Use the direct ports for local diagnostics. See the [README](../README.md) for startup instructions and a gateway shopping flow.

Send JSON request bodies with `Content-Type: application/json`. Send `Authorization: Bearer <jwt>` for authenticated routes. The gateway and the owning service verify the token and enforce the required role. Prices and totals are whole US cents. Resource IDs are 24 hexadecimal characters.

## Routes

| Method and path | Owning service | Access | Success |
| --- | --- | --- | --- |
| `POST /api/users/register` | User, `4001` | Public | `201` `{ user, token }` |
| `POST /api/users/login` | User, `4001` | Public | `200` `{ user, token }` |
| `GET /api/users/me` | User, `4001` | Signed in | `200` `{ user }` |
| `GET /api/products` | Product, `4002` | Public | `200` `{ products, page, limit, total }` |
| `GET /api/products/:id` | Product, `4002` | Public | `200` `{ product }` |
| `POST /api/products` | Product, `4002` | Administrator | `201` `{ product }` |
| `PATCH /api/products/:id` | Product, `4002` | Administrator | `200` `{ product }` |
| `DELETE /api/products/:id` | Product, `4002` | Administrator | `204` empty body |
| `POST /api/orders` | Order, `4003` | Signed in | `201` `{ order }` |
| `GET /api/orders` | Order, `4003` | Signed in, own orders | `200` `{ orders, page, limit, total }` |
| `GET /api/orders/:id` | Order, `4003` | Order owner or administrator | `200` `{ order }` |
| `PATCH /api/orders/:id/status` | Order, `4003` | Administrator | `200` `{ order }` |

Catalog and order collections support `?page=1&limit=20`, which are the defaults. The maximum limit is 100. The catalog supports pages through 10,000 and sorts by name. Order history supports pages through 100,000 and lists recent orders first. `total` counts the matching records before pagination.

## Users

Registration takes `name`, `email`, and `password`. Login takes `email` and `password`. Email addresses are trimmed and lowercased. Names must contain 2–100 characters. Passwords must contain at least 8 characters and fit within bcrypt's 72-byte UTF-8 limit. Registration creates a `customer` account.

```json
{
  "name": "Dev Shopper",
  "email": "shopper@example.test",
  "password": "sample-dev-only-17"
}
```

Registration and login return the same payload shape. `GET /api/users/me` returns the `user` object wrapped in `{ "user": ... }`.

```json
{
  "user": {
    "id": "651000000000000000000101",
    "name": "Dev Shopper",
    "email": "shopper@example.test",
    "role": "customer"
  },
  "token": "<jwt>"
}
```

Duplicate registration returns `409 EMAIL_IN_USE`. Incorrect credentials return `401 INVALID_CREDENTIALS`.

## Products

Create a product with `name`, `priceCents`, and `inventory`. The optional `description` defaults to an empty string. `PATCH` accepts a subset of these fields and requires at least one. The name must contain 2–120 characters and the description may contain up to 1,000. `priceCents` accepts integers from 1 to 100,000,000. Admin inventory input accepts integers from 0 to 1,000,000,000. Updating `inventory` sets its available count to the supplied value.

```json
{
  "name": "Cable Organizer",
  "description": "Reusable desktop cable organizer.",
  "priceCents": 1200,
  "inventory": 15
}
```

Catalog entries use this shape. The create, update, and detail endpoints wrap one entry in `{ "product": ... }`.

```json
{
  "id": "651000000000000000000001",
  "name": "Cloud Wireless Headphones",
  "description": "Over-ear wireless headphones with soft ear cushions and up to 30 hours of listening.",
  "priceCents": 8900,
  "inventory": 24
}
```

## Orders

Create an order with 1–20 distinct products and a whole `quantity` of 1–100 for each product. The order takes ownership from the access token and prices from the Product Service inventory reservation response.

```json
{
  "items": [
    { "productId": "651000000000000000000001", "quantity": 2 }
  ]
}
```

Order history contains entries with this shape. Create, detail, and status update wrap one entry in `{ "order": ... }`. The direct Order Service create response also sends `Location: /api/orders/<id>`.

```json
{
  "id": "651000000000000000000201",
  "items": [
    {
      "productId": "651000000000000000000001",
      "name": "Cloud Wireless Headphones",
      "quantity": 2,
      "unitPriceCents": 8900
    }
  ],
  "totalCents": 17800,
  "status": "placed",
  "createdAt": "2026-12-06T10:30:00.000Z",
  "updatedAt": "2026-12-06T10:30:00.000Z"
}
```

Status updates take an object such as `{ "status": "processing" }` and advance one step through `placed → processing → shipped → delivered`. An invalid transition returns `409`. Order ID lookups by a different customer return `404`.

## Internal inventory

The Order Service calls the following endpoints directly on the Product Service with `X-Internal-Token`.

| Endpoint | Request | Success |
| --- | --- | --- |
| `POST /internal/inventory/:id/reserve` | `{ "quantity": 2 }` | `200` `{ "item": { "productId": "651000000000000000000001", "name": "Cloud Wireless Headphones", "unitPriceCents": 8900, "quantity": 2 } }` |
| `POST /internal/inventory/:id/release` | `{ "quantity": 2 }` | `204` empty body |

The internal quantity range is 1–1,000. A missing product returns `404 PRODUCT_NOT_FOUND`. Insufficient available stock returns `409 INSUFFICIENT_INVENTORY`. For compensation behavior and uncertain failure outcomes, see the [architecture guide](architecture.md).

## Probes and errors

Every backend exposes `GET /health` for liveness, `GET /ready` for dependency readiness, and `GET /metrics` for Prometheus text exposition. Liveness responds with `{ "status": "ok", "service": "order-service" }`. Readiness responds with `200` and `ready`, or `503` and `not_ready`, in the same shape. The `service` field identifies the backend that handled the probe.

Responses include `X-Request-Id` and `X-Correlation-Id`. Supply either ID to trace a local request through logs. Each accepts 1–64 letters, numbers, dots, underscores, or hyphens and must start with a letter or number. The backend generates a request ID when needed and defaults the correlation ID to the request ID.

```json
{
  "error": {
    "code": "INSUFFICIENT_INVENTORY",
    "message": "One or more items do not have enough stock."
  },
  "requestId": "checkout-example"
}
```

| Status | Typical cause |
| --- | --- |
| `400` | Invalid JSON, input, resource ID, or unavailable product in an order |
| `401` | Missing or invalid token, or incorrect login credentials |
| `403` | Signed-in user lacks administrator access |
| `404` | Unknown route, missing resource, or an order outside the caller's access |
| `409` | Duplicate email, insufficient inventory, or invalid order status transition |
| `413` | JSON request body exceeds 32 KiB |
| `415` | Unsupported request encoding or media type |
| `500` | Unexpected error when calling a service directly |
| `502` | Unexpected downstream response |
| `503` | Unavailable database or downstream service, or uncertain order insert |
| `504` | Downstream timeout |

The gateway returns safe messages and may use a generic error code for a downstream status. `ORDER_OUTCOME_UNKNOWN` means the server could not confirm whether an order was stored. Check order history before submitting again. A checkout request that times out at the gateway can also finish at the Order Service after the gateway response.

## Direct service curl examples

Run these commands in Bash with `curl` and `jq` after starting the applications and seeding products. On a repeat run, the registration command can return `409` and the login command can reuse the account.

```bash
GATEWAY_URL=http://localhost:8080
USERS_URL=http://localhost:4001
PRODUCTS_URL=http://localhost:4002
ORDERS_URL=http://localhost:4003

for BASE_URL in "$GATEWAY_URL" "$USERS_URL" "$PRODUCTS_URL" "$ORDERS_URL"; do
  curl -sS "${BASE_URL}/health"
  printf '\n'
  curl -sS -i "${BASE_URL}/ready"
  curl -fsS "${BASE_URL}/metrics" | sed -n '1,12p'
done

curl -sS -H 'Content-Type: application/json' \
  -d '{"name":"Dev Shopper","email":"shopper@example.test","password":"sample-dev-only-17"}' \
  "$USERS_URL/api/users/register"

SHOPPER_TOKEN=$(curl -fsS -H 'Content-Type: application/json' \
  -d '{"email":"shopper@example.test","password":"sample-dev-only-17"}' \
  "$USERS_URL/api/users/login" | jq -er '.token')

curl -fsS -H "Authorization: Bearer $SHOPPER_TOKEN" "$USERS_URL/api/users/me"
curl -fsS "$PRODUCTS_URL/api/products?page=1&limit=20"
curl -fsS "$PRODUCTS_URL/api/products/651000000000000000000001"

ORDER_JSON=$(curl -fsS -H "Authorization: Bearer $SHOPPER_TOKEN" \
  -H 'Content-Type: application/json' -H 'X-Correlation-Id: checkout-example' \
  -d '{"items":[{"productId":"651000000000000000000001","quantity":1}]}' \
  "$ORDERS_URL/api/orders")
printf '%s\n' "$ORDER_JSON" | jq .
ORDER_ID=$(printf '%s\n' "$ORDER_JSON" | jq -er '.order.id')

curl -fsS -H "Authorization: Bearer $SHOPPER_TOKEN" "$ORDERS_URL/api/orders"
curl -fsS -H "Authorization: Bearer $SHOPPER_TOKEN" "$ORDERS_URL/api/orders/$ORDER_ID"
```

## Administrator curl examples

From the `cloudcart` directory, use the User Service seed script to provision a local administrator. The script uses `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` from the shell or the User Service `.env`. Choose an email unused by customer accounts. Re-running the seed for an existing administrator preserves its password.

```bash
ADMIN_NAME='CloudCart Admin'
ADMIN_EMAIL='admin@example.test'
read -r -s -p 'Development admin password: ' ADMIN_PASSWORD
printf '\n'

ADMIN_NAME="$ADMIN_NAME" ADMIN_EMAIL="$ADMIN_EMAIL" ADMIN_PASSWORD="$ADMIN_PASSWORD" \
  npm --prefix services/user-service run seed:admin

ADMIN_TOKEN=$(ADMIN_EMAIL="$ADMIN_EMAIL" ADMIN_PASSWORD="$ADMIN_PASSWORD" jq -n \
  '{email:env.ADMIN_EMAIL,password:env.ADMIN_PASSWORD}' | curl -fsS -H 'Content-Type: application/json' \
  --data-binary @- "$GATEWAY_URL/api/users/login" | jq -er '.token')
unset ADMIN_PASSWORD

PRODUCT_JSON=$(curl -fsS -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"name":"Cable Organizer","description":"Reusable desktop cable organizer.","priceCents":1200,"inventory":15}' \
  "$GATEWAY_URL/api/products")
PRODUCT_ID=$(printf '%s\n' "$PRODUCT_JSON" | jq -er '.product.id')

curl -fsS -X PATCH -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H 'Content-Type: application/json' -d '{"priceCents":1100,"inventory":20}' \
  "$GATEWAY_URL/api/products/$PRODUCT_ID"

curl -fsS -X PATCH -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H 'Content-Type: application/json' -d '{"status":"processing"}' \
  "$GATEWAY_URL/api/orders/$ORDER_ID/status"

curl -fsS -i -X DELETE -H "Authorization: Bearer $ADMIN_TOKEN" \
  "$GATEWAY_URL/api/products/$PRODUCT_ID"
```
