-- Run once on the D1 database bound as DB. Test and live inventory are isolated.
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL CHECK(mode IN ('test','live')),
  state TEXT NOT NULL CHECK(state IN ('creating','pending','paid','expired','failed')),
  items TEXT NOT NULL,
  params TEXT NOT NULL,
  subtotal INTEGER NOT NULL,
  currency TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  session_id TEXT UNIQUE,
  checkout_url TEXT,
  paid_at INTEGER
);
CREATE TABLE IF NOT EXISTS order_items (
  order_id TEXT NOT NULL REFERENCES orders(id),
  product_id TEXT NOT NULL,
  size TEXT NOT NULL,
  option TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK(quantity > 0),
  size_limit INTEGER NOT NULL,
  variant_limit INTEGER,
  PRIMARY KEY(order_id, product_id, size, option)
);
CREATE INDEX IF NOT EXISTS inventory_lookup ON order_items(product_id,size,option);
CREATE INDEX IF NOT EXISTS open_orders ON orders(state,created_at);
-- D1 batches are atomic. The trigger checks shared size stock and optional variant stock.
CREATE TRIGGER IF NOT EXISTS reserve_stock BEFORE INSERT ON order_items
BEGIN
  SELECT CASE WHEN NEW.quantity + COALESCE((
    SELECT SUM(i.quantity) FROM order_items i JOIN orders o ON o.id=i.order_id
    WHERE i.product_id=NEW.product_id AND i.size=NEW.size
      AND o.mode=(SELECT mode FROM orders WHERE id=NEW.order_id)
      AND o.state IN ('creating','pending','paid')
  ),0) > NEW.size_limit THEN RAISE(ABORT,'OUT_OF_STOCK') END;
  SELECT CASE WHEN NEW.variant_limit IS NOT NULL AND NEW.quantity + COALESCE((
    SELECT SUM(i.quantity) FROM order_items i JOIN orders o ON o.id=i.order_id
    WHERE i.product_id=NEW.product_id AND i.size=NEW.size AND i.option=NEW.option
      AND o.mode=(SELECT mode FROM orders WHERE id=NEW.order_id)
      AND o.state IN ('creating','pending','paid')
  ),0) > NEW.variant_limit THEN RAISE(ABORT,'OUT_OF_STOCK') END;
END;
CREATE TABLE IF NOT EXISTS checkout_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  until_at INTEGER NOT NULL
);
