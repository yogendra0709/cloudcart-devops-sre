import { useState } from 'react';
import { MAX_DISTINCT_ITEMS, quantityLimit } from './cart.js';
import { AppError, EmptyState, Loading, money, Pagination, ProductArt, useApiResource } from './components.jsx';

export function Catalog({ cart, onAdd, placingOrder }) {
  const [page, setPage] = useState(1);
  const { data, error, loading, retry } = useApiResource(`/api/products?page=${page}&limit=12`);

  return (
    <>
      <section className="hero" aria-labelledby="shop-title">
        <div className="hero__copy">
          <h1 id="shop-title">Everyday gear</h1>
          <p>Desk essentials and carry gear for work and wherever the day takes you.</p>
          <a className="button button--primary" href="#product-list">Browse products <span aria-hidden="true">↗</span></a>
        </div>
        <ProductArt name="Cloud Wireless Headphones" className="hero__art" />
      </section>

      <section id="product-list" className="catalog" aria-labelledby="product-list-heading">
        <div className="section-heading">
          <h2 id="product-list-heading">Shop products</h2>
          {data && <span>{data.total} {data.total === 1 ? 'product' : 'products'}</span>}
        </div>
        {loading && <Loading>Loading products…</Loading>}
        {error && <AppError error={error} retry={retry} />}
        {data && data.total === 0 && <EmptyState title="The catalog is empty"><p>Products will appear here when they’re available.</p></EmptyState>}
        {data && data.total > 0 && data.products.length === 0 && <p>No products on this page.</p>}
        {data?.products.length > 0 && (
          <ul className="product-grid">
            {data.products.map((product) => {
              const quantity = cart.find((line) => line.productId === product.id)?.quantity ?? 0;
              const reachedLimit = quantity >= quantityLimit(product);
              const cartFull = quantity === 0 && cart.length >= MAX_DISTINCT_ITEMS;
              const buttonLabel = cartFull ? 'Cart is full' : reachedLimit && quantity > 0 ? 'Limit reached' : 'Add to cart';
              return (
                <li className="product-card" key={product.id}>
                  <ProductArt name={product.name} />
                  <div className="product-card__content">
                    <div className="product-card__title">
                      <h3>{product.name}</h3>
                      <span className="price">{money(product.priceCents)}</span>
                    </div>
                    {product.description && <p>{product.description}</p>}
                    <div className="product-card__actions">
                      <span className={product.inventory ? 'stock' : 'stock stock--empty'}>
                        {product.inventory ? `${product.inventory} in stock` : 'Out of stock'}
                      </span>
                      <button
                        className="button button--secondary button--small"
                        type="button"
                        aria-label={`${buttonLabel} — ${product.name}`}
                        disabled={placingOrder || reachedLimit || cartFull}
                        onClick={() => onAdd(product)}
                      >
                        {buttonLabel}
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {data && <Pagination page={page} limit={data.limit} total={data.total} setPage={setPage} />}
      </section>
    </>
  );
}
