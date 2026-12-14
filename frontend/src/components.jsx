import { useEffect, useState } from 'react';
import { request } from './api.js';
import catalogImage from './assets/catalog.webp';

const priceFormatter = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const catalogPositions = {
  'Cloud Wireless Headphones': '0% 0%',
  'Studio Mechanical Keyboard': '50% 0%',
  'Orbit Wireless Mouse': '100% 0%',
  'Loop USB-C Hub': '0% 100%',
  'Canvas Laptop Sleeve': '50% 100%',
  'Drift Insulated Bottle': '100% 100%',
};

export function money(cents) {
  return priceFormatter.format(cents / 100);
}

export function useApiResource(path, token) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const current = result?.path === path && result?.token === token && result?.revision === revision;

  useEffect(() => {
    const controller = new AbortController();
    request(path, { token, signal: controller.signal }).then(
      (data) => {
        if (!controller.signal.aborted) setResult({ path, token, revision, data });
      },
      (error) => {
        if (!controller.signal.aborted) setResult({ path, token, revision, error });
      },
    );
    return () => controller.abort();
  }, [path, token, revision]);

  return { ...(current ? result : { loading: true }), retry: () => setRevision((value) => value + 1) };
}

export function ProductArt({ name, className = '' }) {
  const position = Object.hasOwn(catalogPositions, name) ? catalogPositions[name] : undefined;
  return (
    <div
      aria-hidden="true"
      className={`product-art ${position ? 'product-art--photo' : 'product-art--placeholder'} ${className}`}
      style={position ? { backgroundImage: `url(${catalogImage})`, backgroundPosition: position } : undefined}
    />
  );
}

export function AppError({ error, retry }) {
  return (
    <div className="notice notice--error" role="alert">
      <div>
        <p>{error.message}</p>
        {error.requestId && <small>Request ID <code>{error.requestId}</code></small>}
      </div>
      {retry && <button className="button button--secondary button--small" type="button" onClick={retry}>Try again</button>}
    </div>
  );
}

export function Loading({ children }) {
  return <div className="loading" role="status"><span aria-hidden="true" />{children}</div>;
}

export function EmptyState({ children, title }) {
  return <div className="empty-state"><h2>{title}</h2>{children}</div>;
}

export function Pagination({ page, limit, total, setPage }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (pages === 1 && page === 1) return null;

  return (
    <nav className="pagination" aria-label="Pagination">
      <button className="button button--secondary button--small" type="button" onClick={() => setPage(page - 1)} disabled={page === 1}>
        Previous
      </button>
      <span>Page {page} of {pages}</span>
      <button className="button button--secondary button--small" type="button" onClick={() => setPage(page + 1)} disabled={page >= pages}>
        Next
      </button>
    </nav>
  );
}
