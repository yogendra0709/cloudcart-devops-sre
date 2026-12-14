import { useEffect, useRef, useState } from 'react';
import { ApiError, request } from './api.js';
import { AppError, EmptyState, Loading, money, Pagination, useApiResource } from './components.jsx';

const dateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const statuses = { placed: 'Placed', processing: 'Processing', shipped: 'Shipped', delivered: 'Delivered' };

export function AuthForm({ mode, afterAuth, changeMode, onSuccess }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);
  const inFlight = useRef(null);
  const registering = mode === 'register';

  useEffect(() => () => inFlight.current?.abort(), []);

  async function submit(event) {
    event.preventDefault();
    if (inFlight.current) return;
    const body = Object.fromEntries(new FormData(event.currentTarget));
    const controller = new AbortController();
    inFlight.current = controller;
    setPending(true);
    setError(null);
    try {
      const result = await request(`/api/users/${mode}`, { method: 'POST', body, signal: controller.signal });
      if (!result.user?.id || typeof result.token !== 'string' || !result.token) {
        throw new ApiError('CloudCart returned an unreadable account response.', { code: 'INVALID_RESPONSE' });
      }
      if (!controller.signal.aborted) onSuccess(result);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      inFlight.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  return (
    <section className="auth-panel surface" aria-labelledby="auth-heading">
      <h1 id="auth-heading">{registering ? 'Create an account' : 'Sign in'}</h1>
      {afterAuth === 'cart' && <p className="muted">Sign in or create an account to place your order.</p>}
      {afterAuth === 'orders' && <p className="muted">Sign in or create an account to see your orders.</p>}
      <form className="auth-form" onSubmit={submit}>
        {registering && (
          <label>
            Name
            <input name="name" autoComplete="name" minLength={2} maxLength={100} required />
          </label>
        )}
        <label>
          Email
          <input name="email" type="email" autoComplete="email" maxLength={254} required />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            autoComplete={registering ? 'new-password' : 'current-password'}
            minLength={registering ? 8 : undefined}
            required
          />
          {registering && <span className="field-hint">Use at least 8 characters.</span>}
        </label>
        {error && <AppError error={error} />}
        <button className="button button--primary" disabled={pending} type="submit">
          {pending ? (registering ? 'Creating account…' : 'Signing in…') : (registering ? 'Create account' : 'Sign in')}
        </button>
      </form>
      <p className="auth-panel__switch">
        {registering ? 'Already have an account?' : 'New to CloudCart?'}{' '}
        <button className="text-button" disabled={pending} type="button" onClick={() => changeMode(registering ? 'login' : 'register')}>
          {registering ? 'Sign in' : 'Create an account'}
        </button>
      </p>
    </section>
  );
}

export function Orders({ session, sessionPending, onSignIn, onShop, confirmation, needsReview, reviewError, onReview, onCart }) {
  return (
    <section aria-labelledby="orders-heading">
      <div className="page-heading">
        <h1 id="orders-heading">Order history</h1>
        {session && <p className="muted">Signed in as {session.user.name}</p>}
      </div>
      {sessionPending && <Loading>Restoring your session…</Loading>}
      {!session && !sessionPending && (
        <EmptyState title="Sign in to see your orders">
          <button className="button button--primary" type="button" onClick={onSignIn}>Sign in</button>
        </EmptyState>
      )}
      {session && (
        <OrderList
          key={session.user.id}
          token={session.token}
          onShop={onShop}
          confirmation={confirmation}
          needsReview={needsReview}
          reviewError={reviewError}
          onReview={onReview}
          onCart={onCart}
          onSignIn={onSignIn}
        />
      )}
    </section>
  );
}

function OrderList({ token, onShop, confirmation, needsReview, reviewError, onReview, onCart, onSignIn }) {
  const [page, setPage] = useState(1);
  const { data, error, loading, retry } = useApiResource(`/api/orders?page=${page}&limit=10`, token);

  return (
    <div className="orders">
      {confirmation && <p className="notice notice--success" role="status">Order placed. Your order ID is <strong>{confirmation}</strong>.</p>}
      {needsReview && (
        <div className="notice notice--warning">
          <div>
            <p>Checkout couldn’t confirm the outcome. Check your recent orders for a match before placing another order.</p>
            {reviewError?.requestId && <small>Request ID <code>{reviewError.requestId}</code></small>}
          </div>
          {data && page === 1 && (
            <button className="button button--secondary button--small" type="button" onClick={() => { onReview(); onCart(); }}>
              I checked my orders
            </button>
          )}
        </div>
      )}
      {loading && <Loading>Loading orders…</Loading>}
      {error?.status === 401 && (
        <div className="notice notice--error" role="alert">
          <p>Your session expired. Sign in again to see your orders.</p>
          <button className="button button--secondary button--small" type="button" onClick={onSignIn}>Sign in</button>
        </div>
      )}
      {error && error.status !== 401 && <AppError error={error} retry={retry} />}
      {data?.total === 0 && (
        <EmptyState title="You haven’t placed any orders">
          <button className="button button--secondary" type="button" onClick={onShop}>Browse products</button>
        </EmptyState>
      )}
      {data && data.total > 0 && data.orders.length === 0 && <p>No orders on this page.</p>}
      {data?.orders.length > 0 && (
        <ul className="order-list">
          {data.orders.map((order) => (
            <li className="surface order-card" key={order.id}>
              <div className="order-card__top">
                <div>
                  <h2>Order <span>{order.id}</span></h2>
                  <time dateTime={order.createdAt}>{dateFormatter.format(new Date(order.createdAt))}</time>
                </div>
                <span className="status-pill">{statuses[order.status] ?? order.status}</span>
              </div>
              <ul className="order-lines">
                {order.items.map((item) => (
                  <li key={item.productId}>
                    <span>{item.name} <small>× {item.quantity}</small></span>
                    <span>{money(item.unitPriceCents * item.quantity)}</span>
                  </li>
                ))}
              </ul>
              <div className="order-total"><span>Total</span><strong>{money(order.totalCents)}</strong></div>
            </li>
          ))}
        </ul>
      )}
      {data && <Pagination page={page} limit={data.limit} total={data.total} setPage={setPage} />}
    </div>
  );
}
