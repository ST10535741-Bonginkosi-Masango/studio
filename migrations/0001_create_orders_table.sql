CREATE TABLE orders (
    id TEXT PRIMARY KEY,
    customer_name TEXT NOT NULL,
    customer_email TEXT NOT NULL,
    customer_phone TEXT NOT NULL,
    delivery_address TEXT NOT NULL,
    delivery_suburb TEXT NOT NULL,
    delivery_city TEXT NOT NULL,
    delivery_province TEXT NOT NULL,
    delivery_postal_code TEXT NOT NULL,
    customer_notes TEXT,
    total_amount INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'ZAR',
    payment_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (payment_status IN ('pending', 'paid', 'failed', 'cancelled')),
    fulfilment_status TEXT NOT NULL DEFAULT 'awaiting_payment'
        CHECK (fulfilment_status IN ('awaiting_payment', 'pre_ordered', 'printing', 'ready', 'shipped', 'completed')),
    payment_reference TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id TEXT NOT NULL,
    product_slug TEXT NOT NULL,
    product_name TEXT NOT NULL,
    print_size TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_price INTEGER NOT NULL,
    line_total INTEGER NOT NULL,
    FOREIGN KEY (order_id) REFERENCES orders(id)
);

CREATE INDEX idx_orders_email ON orders(customer_email);
CREATE INDEX idx_orders_payment_status ON orders(payment_status);
CREATE INDEX idx_orders_fulfilment_status ON orders(fulfilment_status);
CREATE INDEX idx_order_items_order_id ON order_items(order_id);