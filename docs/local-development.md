# Local development

## Prepare the applications

Install Node.js 22.12 or newer and start a local MongoDB 7.0 or newer instance. Run the following in PowerShell from `cloudcart/` to install packages and copy the environment examples. The copy checks preserve existing local settings.

```powershell
$apps = 'frontend', 'api-gateway', 'services/user-service', 'services/product-service', 'services/order-service'
foreach ($app in $apps) {
    npm.cmd ci --prefix $app
    if ($LASTEXITCODE -ne 0) { throw "npm ci failed for $app" }
    if (!(Test-Path -LiteralPath "$app/.env")) {
        Copy-Item -LiteralPath "$app/.env.example" -Destination "$app/.env"
    }
}
```

Generate two independent random strings with the following command. Paste the first into `JWT_SECRET` in the four backend `.env` files. Paste the second into `INTERNAL_API_TOKEN` in the Product and Order `.env` files.

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Set `MONGODB_URI` if your MongoDB instance uses a different address or authentication. Review ports and origins in the [configuration reference](configuration.md). Keep credentials in the process environment or the ignored `.env` files.

## Seed a catalog and an administrator

Run `npm run seed:products --prefix services/product-service` to add six example products. Re-running the seed leaves existing sample records as they are and adds any samples missing from the catalog.

To test product and order administration, fill in `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` in `services/user-service/.env`, then run `npm run seed:admin --prefix services/user-service`. The email must be unused or already belong to an administrator. Use the login endpoint to get an administrator bearer token. Shopper registration is available in the storefront and requires no seed account.

## Start and verify

Run each command in a separate terminal from `cloudcart/`. In Windows PowerShell, use `npm.cmd` if shell execution policy blocks `npm.ps1`.

```sh
npm start --prefix services/user-service
npm start --prefix services/product-service
npm start --prefix services/order-service
npm start --prefix api-gateway
npm start --prefix frontend
```

1. Check `curl http://localhost:8080/ready`. Expect `200` when all services and their dependencies are ready.
2. Open [CloudCart on localhost](http://localhost:3000). Register a shopper, add a product to the cart, and place an order.
3. Open the storefront’s order history. The new order should have status `placed`.
4. Reload the catalog. The product’s available quantity should have decreased by the ordered quantity.
5. Use the [API examples](api-documentation.md) to inspect the order or update its status with an admin token.

Use `npm run dev` in a backend directory for Node watch mode. The frontend’s `npm start` runs the Vite development server. Run `npm run build --prefix frontend` to generate `frontend/dist/` and `npm run preview --prefix frontend` to preview that build.

## Observe a dependency failure

Stop Product Service while the other apps are running. Gateway and Order Service liveness should remain available and their `/ready` endpoints should respond `503`. The gateway returns `503` for catalog calls and Order Service returns a dependency error for checkout. Restart Product Service and verify that readiness recovers. Run `curl http://localhost:8080/metrics` after issuing requests, or check stdout by request or correlation ID to see how the outage was reported.
