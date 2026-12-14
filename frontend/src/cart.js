export const MAX_ITEM_QUANTITY = 100;
export const MAX_DISTINCT_ITEMS = 20;

export function quantityLimit(product) {
  return Math.min(product.inventory, MAX_ITEM_QUANTITY);
}

export function addToCart(cart, product) {
  const productId = product.id;
  const previous = cart.find((line) => line.productId === productId);
  if ((previous?.quantity ?? 0) >= quantityLimit(product)) return cart;
  if (!previous && cart.length >= MAX_DISTINCT_ITEMS) return cart;

  const entry = { productId, name: product.name, priceCents: product.priceCents, quantity: (previous?.quantity ?? 0) + 1 };
  return previous ? cart.map((line) => (line.productId === productId ? entry : line)) : [...cart, entry];
}

export function setCartQuantity(cart, productId, quantity) {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_ITEM_QUANTITY) return cart;
  return cart.map((line) => (line.productId === productId ? { ...line, quantity } : line));
}

export function orderItems(cart) {
  return cart.map(({ productId, quantity }) => ({ productId, quantity }));
}

export function cartTotal(cart) {
  return cart.reduce((sum, line) => sum + line.priceCents * line.quantity, 0);
}

export function readCart(storage = { getItem: (key) => window.localStorage.getItem(key) }) {
  try {
    const lines = JSON.parse(storage.getItem('cloudcart.cart') ?? '[]');
    if (!Array.isArray(lines)) return [];
    const valid = lines.filter((line) => (
      typeof line?.productId === 'string' && /^[a-f\d]{24}$/i.test(line.productId)
      && typeof line.name === 'string' && Number.isSafeInteger(line.priceCents) && line.priceCents > 0
      && Number.isInteger(line.quantity) && line.quantity > 0 && line.quantity <= MAX_ITEM_QUANTITY
    ));
    return [...new Map(valid.map((entry) => [entry.productId, entry])).values()].slice(0, MAX_DISTINCT_ITEMS);
  } catch {
    return [];
  }
}
