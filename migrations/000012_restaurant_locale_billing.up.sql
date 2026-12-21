ALTER TABLE restaurants
    ADD COLUMN currency   TEXT NOT NULL DEFAULT 'LKR' CHECK (currency ~ '^[A-Z]{3}$'),
    ADD COLUMN timezone   TEXT NOT NULL DEFAULT 'Asia/Colombo',
    ADD COLUMN plan       TEXT NOT NULL DEFAULT 'TRIAL' CHECK (plan IN ('TRIAL', 'MENU', 'ORDERS')),
    ADD COLUMN paid_until TIMESTAMPTZ;
