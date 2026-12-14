# Architecture and operational behavior

The React storefront uses the gateway for browsing, authentication, checkout, and history. The gateway forwards only the defined public and authenticated API routes. Each data service owns its MongoDB database. The backend app directories contain their own HTTP runtime modules so that each can be installed and started in isolation.

```mermaid
sequenceDiagram
    participant Store as Storefront
    participant Gateway as API Gateway
    participant Order as Order Service
    participant Product as Product Service
    participant Orders as orders_db
    Store->>Gateway: POST /api/orders with bearer token
    Gateway->>Order: Forward request, token and IDs
    Order->>Product: Reserve each product with internal token
    Product-->>Order: Product names and prices at reservation time
    Order->>Orders: Save placed order with price snapshots
    Order-->>Gateway: 201 with order
    Gateway-->>Store: 201 with order
```

## Authentication and authority

User Service hashes passwords with bcrypt and issues expiring HS256 JWTs. The gateway and resource-owning services verify signature, issuer, audience, expiration, and role. The order owner comes from the verified token. Customer registration creates a customer account. The User Service seed command creates a development administrator. The internal stock endpoints authenticate Order Service using a separate shared secret.

## Inventory and checkout consistency

Product Service uses a conditional atomic update on each product that decrements inventory only when enough stock exists. That update provides the price and name recorded in the order. Reservations for different products and the order insert are separate operations. There is no distributed transaction or automatic reconciliation job.

If a line fails, Order Service makes a best-effort release of stock on acknowledged reservations. An interrupted HTTP response can leave a reservation that was applied by Product Service before Order Service learned its outcome. A process crash, failed release, or unknown MongoDB insert outcome can also require stock reconciliation. Order Service retains stock when the order insert may have succeeded. Application logs carry request and correlation IDs that help trace these cases.

Clients should check their order history before resubmitting a checkout that returned a timeout or an unknown outcome. Checkout has no idempotency key, so resubmitting can create a second order. Admin inventory updates replace the count with an absolute value. Coordinate absolute adjustments with active checkout traffic to avoid overwriting a concurrent reservation. Orders preserve product snapshots if the catalog changes later.

## Runtime endpoints

| Endpoint | Purpose | Failure behavior |
| --- | --- | --- |
| `GET /health` | Confirms the process can respond to HTTP | Returns `200` independent of service dependencies |
| `GET /ready` | Checks whether dependencies can serve application traffic | Returns `503` with a generic `not_ready` status |
| `GET /metrics` | Exports Prometheus text over HTTP | Returns process and HTTP metrics |

User and Product Services ping their database. Order Service checks its database and Product Service readiness. The gateway checks the readiness of all three services in parallel. A database connection is required at startup for each data service. After startup, a dependency outage changes readiness while liveness remains available.

All backends propagate `X-Request-Id` and `X-Correlation-Id` on outgoing service requests and return them on responses. Incoming IDs up to 64 characters using letters, digits, periods, underscores, and hyphens are accepted when they start with a letter or digit. A request without a valid ID gets a generated UUID. Correlation defaults to the request ID.

Pino writes structured logs to stdout. Request, response, and metrics fields use route templates to keep path IDs, query strings, and credentials out of instrumentation. `http_requests_total`, `http_request_duration_seconds`, and `http_errors_total` use `method`, `route`, and `status_code` labels. Client disconnects are observed as `499`; HTTP `4xx` and `5xx` responses contribute to the error counter. A process owns its metric registry, so scrape the endpoint on each backend to see its observations.

On `SIGTERM` or `SIGINT`, each backend enters draining mode, closes its HTTP listener, and gives in-flight requests a bounded period to finish. Data services then disconnect from MongoDB. A process exits with a nonzero status if the deadline expires.
