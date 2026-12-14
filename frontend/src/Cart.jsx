import { useEffect, useState } from 'react';
import { request } from './api.js';
import { cartTotal, quantityLimit } from './cart.js';
import { AppError, EmptyState, Loading, money, ProductArt } from './components.jsx';

function useCartStock(cart, checkoutError) {
  const products = cart.map((line) => line.productId).join(',');
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!products) return undefined;

    const controller = new AbortController();
    const checks = products.split(',').map(async (id) => {
      try {
        const data = await request(`/api/products/${id}`, { signal: controller.signal });
        return [id, { product: data.product }];
      } catch (error) {
        return [id, { error }];
      }
    });

    Promise.all(checks).then((entries) => {
      if (!controller.signal.aborted) {
        setResult({ products, revision, checkoutError, stock: Object.fromEntries(entries) });
      }
    });
    return () => controller.abort();
  }, [products, revision, checkoutError]);

  const current = result?.products === products && result?.revision === revision && result?.checkoutError === checkoutError;
  return { stock: current ? result.stock : null, refresh: () => setRevision((value) => value + 1) };
}

export function Cart({ cart, changeQuantity, remove, onShop, session, sessionPending, onSignIn, onCheckout, placingOrder, checkoutError, needsReview, onOrders }) {
  const { stock, refresh } = useCartStock(cart, checkoutError);
  const quote = cart.map((line) => {
    const entry = stock?.[line.productId];
    return entry?.product
      ? { ...line, name: entry.product.name, priceCents: entry.product.priceCents, limit: quantityLimit(entry.product) }
      : line;
  });
  const stockError = stock && Object.values(stock).find(({ error }) => error && error.status !== 404)?.error;
  const valid = Boolean(stock) && quote.every((line) => line.limit >= line.quantity);
  const checkoutBlocked = sessionPending || placingOrder || !valid || needsReview;

  return (
    <section aria-labelledby="cart-heading">
      <div className="page-heading"><h1 id="cart-heading">Your cart</h1></div>
      {cart.length === 0 ? (
        <EmptyState title="Your cart is empty">
          <button className="button button--primary" type="button" onClick={onShop}>Browse products</button>
        </EmptyState>
      ) : (
        <div className="cart-layout">
          <div>
            {!stock && <Loading>Checking prices and stock…</Loading>}
            {stockError && <AppError error={stockError} retry={refresh} />}
            <ul className="surface cart-lines">
              {quote.map((line) => (
                <li className="cart-line" key={line.productId}>
                  <ProductArt name={line.name} />
                  <div className="cart-line__name">
                    <h2>{line.name}</h2>
                    <p className="muted">{money(line.priceCents)} each</p>
                    {stock?.[line.productId]?.error?.status === 404 && <p className="item-error">This product is no longer available.</p>}
                    {line.limit < line.quantity && (
                      <p className="item-error">{line.limit > 0 ? `Only ${line.limit} available. Reduce the quantity.` : 'Out of stock. Remove this product to continue.'}</p>
                    )}
                  </div>
                  <div className="cart-line__controls">
                    <div className="stepper" role="group" aria-label={`Quantity for ${line.name}`}>
                      <button
                        type="button"
                        aria-label={`Decrease quantity of ${line.name}`}
                        onClick={() => changeQuantity(line.productId, line.quantity - 1)}
                        disabled={placingOrder || line.quantity === 1}
                      >−</button>
                      <span>{line.quantity}</span>
                      <button
                        type="button"
                        aria-label={`Increase quantity of ${line.name}`}
                        onClick={() => changeQuantity(line.productId, line.quantity + 1)}
                        disabled={placingOrder || !(line.quantity < line.limit)}
                      >+</button>
                    </div>
                    <button className="text-button text-button--quiet" type="button" aria-label={`Remove ${line.name}`} disabled={placingOrder} onClick={() => remove(line.productId)}>
                      Remove
                    </button>
                  </div>
                  <span className="cart-line__total">{money(line.priceCents * line.quantity)}</span>
                </li>
              ))}
            </ul>
            <button className="text-button cart-layout__shop" type="button" onClick={onShop}>Continue shopping</button>
          </div>
          <section className="surface checkout" aria-labelledby="checkout-heading">
            <h2 id="checkout-heading">Order summary</h2>
            <div className="checkout__total"><span>Subtotal</span><strong>{money(cartTotal(quote))}</strong></div>
            {checkoutError && <AppError error={checkoutError} />}
            {needsReview && (
              <div className="notice notice--warning">
                <p>Check your recent orders before trying checkout again.</p>
                <button className="text-button" type="button" onClick={onOrders}>Review order history</button>
              </div>
            )}
            <button className="button button--primary" type="button" disabled={checkoutBlocked} onClick={session ? onCheckout : onSignIn}>
              {placingOrder ? 'Placing order…' : session ? 'Place order' : 'Sign in to order'}
            </button>
          </section>
        </div>
      )}
    </section>
  );
}
