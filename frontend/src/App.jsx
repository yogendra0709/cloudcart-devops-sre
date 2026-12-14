import { useEffect, useRef, useState } from 'react';
import { AuthForm, Orders } from './Account.jsx';
import { ApiError, request } from './api.js';
import { Cart } from './Cart.jsx';
import { addToCart, orderItems, readCart, setCartQuantity } from './cart.js';
import { Catalog } from './Catalog.jsx';

const tokenKey = 'cloudcart.token';
const reviewKey = 'cloudcart.reviewOrder';

function sessionValue(key) {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function saveSessionValue(key, value) {
  try {
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } catch {
    // Storage can be disabled. The current tab still works in memory.
  }
}

export function App() {
  const [view, setView] = useState('shop');
  const [authMode, setAuthMode] = useState('login');
  const [afterAuth, setAfterAuth] = useState('shop');
  const [initialToken] = useState(() => sessionValue(tokenKey));
  const [session, setSession] = useState(null);
  const [sessionPending, setSessionPending] = useState(Boolean(initialToken));
  const [sessionMessage, setSessionMessage] = useState('');
  const [cart, setCart] = useState(readCart);
  const [cartAnnouncement, setCartAnnouncement] = useState('');
  const [placingOrder, setPlacingOrder] = useState(false);
  const [checkoutError, setCheckoutError] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [reviewUser, setReviewUser] = useState(() => sessionValue(reviewKey));
  const checkoutInFlight = useRef(false);
  const main = useRef(null);
  const count = cart.reduce((sum, item) => sum + item.quantity, 0);
  const needsReview = Boolean(session && reviewUser === session.user.id);

  useEffect(() => {
    try {
      localStorage.setItem('cloudcart.cart', JSON.stringify(cart));
    } catch {
      // The current cart remains available if storage is disabled or full.
    }
  }, [cart]);

  useEffect(() => {
    if (!initialToken) return undefined;

    const controller = new AbortController();
    request('/api/users/me', { token: initialToken, signal: controller.signal }).then(
      ({ user }) => {
        if (!controller.signal.aborted) {
          setSession({ token: initialToken, user });
          setSessionPending(false);
        }
      },
      (error) => {
        if (!controller.signal.aborted) {
          if (error.status === 401) saveSessionValue(tokenKey, null);
          setSessionMessage(error.status === 401 ? 'Your session expired. Sign in again to continue.' : 'Couldn’t restore your session. Sign in again to continue.');
          setSessionPending(false);
        }
      },
    );
    return () => controller.abort();
  }, [initialToken]);

  function navigate(next) {
    if (next === view) return;
    setView(next);
    window.scrollTo(0, 0);
    requestAnimationFrame(() => main.current?.focus({ preventScroll: true }));
  }

  function openAuth(destination, mode = 'login') {
    setSession(null);
    saveSessionValue(tokenKey, null);
    setAuthMode(mode);
    setAfterAuth(destination);
    navigate('auth');
  }

  function authenticate(result) {
    saveSessionValue(tokenKey, result.token);
    setSession(result);
    setConfirmation(null);
    setSessionMessage('');
    navigate(afterAuth);
  }

  function signOut() {
    saveSessionValue(tokenKey, null);
    setSession(null);
    setConfirmation(null);
    setCheckoutError(null);
    setSessionMessage('');
    navigate('shop');
  }

  function addProduct(product) {
    const updated = addToCart(cart, product);
    if (updated === cart) return;
    setCart(updated);
    setCheckoutError(null);
    setCartAnnouncement(`${product.name} added. ${count + 1} ${count === 0 ? 'item' : 'items'} in your cart.`);
  }

  function changeQuantity(productId, quantity) {
    setCart((value) => setCartQuantity(value, productId, quantity));
    setCheckoutError(null);
  }

  function removeProduct(productId) {
    setCart((value) => value.filter((line) => line.productId !== productId));
    setCheckoutError(null);
  }

  function finishReview() {
    saveSessionValue(reviewKey, null);
    setReviewUser(null);
    setCheckoutError(null);
  }

  async function placeOrder() {
    if (!session || !cart.length || needsReview || checkoutInFlight.current) return;
    checkoutInFlight.current = true;
    setPlacingOrder(true);
    setCheckoutError(null);
    try {
      const { order } = await request('/api/orders', {
        method: 'POST',
        token: session.token,
        body: { items: orderItems(cart) },
      });
      if (!order?.id) throw new ApiError('CloudCart couldn’t confirm your order.', { code: 'INVALID_RESPONSE' });
      setCart([]);
      setConfirmation(order.id);
      navigate('orders');
    } catch (error) {
      if (error.status === 401) {
        setSessionMessage('Your session expired. Sign in again to place your order.');
        openAuth('cart');
      } else {
        setCheckoutError(error);
        if (error.status >= 500 || error.code === 'NETWORK_ERROR' || error.code === 'INVALID_RESPONSE') {
          saveSessionValue(reviewKey, session.user.id);
          setReviewUser(session.user.id);
          setConfirmation(null);
          navigate('orders');
        }
      }
    } finally {
      checkoutInFlight.current = false;
      setPlacingOrder(false);
    }
  }

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="site-header">
        <div className="header-inner shell">
          <button className="brand" type="button" onClick={() => navigate('shop')}>
            <span className="brand__icon" aria-hidden="true"><span /></span>CloudCart
          </button>
          <nav className="site-nav" aria-label="Main">
            <button className="nav-link" type="button" aria-current={view === 'shop' ? 'page' : undefined} onClick={() => navigate('shop')}>Shop</button>
            <button className="nav-link" type="button" aria-current={view === 'orders' ? 'page' : undefined} onClick={() => navigate('orders')}>Orders</button>
          </nav>
          <div className="header-actions">
            {session ? (
              <button className="text-button text-button--quiet" type="button" disabled={placingOrder} onClick={signOut}>Sign out</button>
            ) : (
              <button className="text-button text-button--quiet" type="button" disabled={sessionPending} onClick={() => openAuth('shop')}>Sign in</button>
            )}
            <button className="button button--secondary button--small cart-link" type="button" aria-current={view === 'cart' ? 'page' : undefined} onClick={() => navigate('cart')}>
              Cart <span className="cart-count">{count}</span>
            </button>
          </div>
        </div>
      </header>

      <main id="main" className="shell page" tabIndex={-1} ref={main}>
        <span className="sr-only" role="status">{cartAnnouncement}</span>
        {sessionMessage && <p className="notice notice--warning" role="status">{sessionMessage}</p>}
        {view === 'shop' && <Catalog cart={cart} onAdd={addProduct} placingOrder={placingOrder} />}
        {view === 'auth' && <AuthForm key={authMode} mode={authMode} afterAuth={afterAuth} changeMode={setAuthMode} onSuccess={authenticate} />}
        {view === 'cart' && (
          <Cart
            cart={cart}
            changeQuantity={changeQuantity}
            remove={removeProduct}
            onShop={() => navigate('shop')}
            session={session}
            sessionPending={sessionPending}
            onSignIn={() => openAuth('cart')}
            onCheckout={placeOrder}
            placingOrder={placingOrder}
            checkoutError={checkoutError}
            needsReview={needsReview}
            onOrders={() => navigate('orders')}
          />
        )}
        {view === 'orders' && (
          <Orders
            session={session}
            sessionPending={sessionPending}
            onSignIn={() => openAuth('orders')}
            onShop={() => navigate('shop')}
            confirmation={confirmation}
            needsReview={needsReview}
          reviewError={checkoutError}
            onReview={finishReview}
            onCart={() => navigate('cart')}
          />
        )}
      </main>
    </>
  );
}
