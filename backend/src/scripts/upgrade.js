/**
 * Non-destructive upgrade for an existing database (keeps all data).
 * Each step has a `check` query that returns n > 0 when the step is already applied,
 * so running this twice is safe:   npm run db:upgrade
 */
const mysql = require('mysql2/promise');
const env = require('../config/env');

const hasColumn = (table, column) =>
  `SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${table}' AND COLUMN_NAME = '${column}'`;

const CATEGORIES = [
  ['general', 'General', 'Laundry, transport, supplies, small repairs'],
  ['food', 'Food', 'Snacks, meals, drinking water'],
  ['utilities', 'Bills & Utilities', 'Electricity, water, internet, LPG'],
  ['salary', 'Salary', 'Staff wages released by the owner'],
  ['agent_commission', 'Agent Commission', 'Agent commissions released by the owner'],
];
const codes = CATEGORIES.map(([c]) => `'${c}'`).join(',');

const STEPS = [
  {
    name: 'bookings.agent_name',
    check: hasColumn('bookings', 'agent_name'),
    sql: ['ALTER TABLE bookings ADD COLUMN agent_name VARCHAR(80) NULL AFTER agent_id'],
  },
  {
    name: 'bookings.agent_fee',
    check: hasColumn('bookings', 'agent_fee'),
    sql: ['ALTER TABLE bookings ADD COLUMN agent_fee DECIMAL(12,2) NULL AFTER agent_name'],
  },
  {
    name: 'bookings.commission_released_at',
    check: hasColumn('bookings', 'commission_released_at'),
    sql: ['ALTER TABLE bookings ADD COLUMN commission_released_at DATETIME NULL AFTER agent_fee'],
  },
  {
    name: 'bank_deposits',
    check: "SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'bank_deposits'",
    sql: [`CREATE TABLE bank_deposits (
      id           INT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      deposit_date DATE NOT NULL,
      amount       DECIMAL(12,2) NOT NULL,
      notes        VARCHAR(255) NULL,
      recorded_by  INT UNSIGNED NULL,
      created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_deposits_user FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE SET NULL,
      CONSTRAINT chk_deposits_amount CHECK (amount > 0),
      INDEX idx_deposits_date (deposit_date)
    ) ENGINE=InnoDB`],
  },
  {
    name: 'expense_categories',
    check: `SELECT ((SELECT COUNT(*) FROM expense_categories WHERE code IN (${codes})) = ${CATEGORIES.length}
             AND (SELECT COUNT(*) FROM expense_categories WHERE code IN ('maintenance','other')) = 0) AS n`,
    sql: [
      ...CATEGORIES.map(([c, n, h]) =>
        `INSERT INTO expense_categories (code, name, hint) VALUES ('${c}', '${n}', '${h}')
           ON DUPLICATE KEY UPDATE name = VALUES(name), hint = VALUES(hint)`),
      `UPDATE expenses SET category_id = (SELECT id FROM expense_categories WHERE code = 'general')
        WHERE category_id IN (SELECT id FROM (SELECT id FROM expense_categories WHERE code IN ('maintenance','other')) old)`,
      "DELETE FROM expense_categories WHERE code IN ('maintenance','other')",
    ],
  },
  {
    name: 'roles.permissions',
    check: `SELECT (COALESCE((SELECT JSON_CONTAINS(permissions, '"commissions.manage"') FROM roles WHERE name = 'owner'), 1) = 1
             AND COALESCE((SELECT JSON_CONTAINS(permissions, '"rooms.manage"') FROM roles WHERE name = 'admin'), 0) = 0) AS n`,
    sql: [
      `UPDATE roles SET permissions = JSON_ARRAY_APPEND(permissions, '$', 'commissions.manage')
        WHERE name = 'owner' AND NOT JSON_CONTAINS(permissions, '"commissions.manage"')`,
      `UPDATE roles SET permissions = JSON_REMOVE(permissions, JSON_UNQUOTE(JSON_SEARCH(permissions, 'one', 'rooms.manage')))
        WHERE name = 'admin' AND JSON_SEARCH(permissions, 'one', 'rooms.manage') IS NOT NULL`,
    ],
  },
  {
    name: 'settings.monthly_target_sales',
    check: "SELECT COUNT(*) AS n FROM settings WHERE setting_key = 'monthly_target_sales'",
    sql: ["INSERT IGNORE INTO settings (setting_key, setting_value) VALUES ('monthly_target_sales', '210000')"],
  },
  {
    name: 'bookings.commission_expense_id',
    check: hasColumn('bookings', 'commission_expense_id'),
    sql: [
      'ALTER TABLE bookings ADD COLUMN commission_expense_id INT UNSIGNED NULL AFTER commission_released_at',
      `ALTER TABLE bookings ADD CONSTRAINT fk_bookings_commission_expense
         FOREIGN KEY (commission_expense_id) REFERENCES expenses(id) ON DELETE SET NULL`,
    ],
  },
  {
    // Old demo seeds stamped some bookings as received in the future, which breaks newest-first lists
    name: 'bookings.no_future_created_at',
    check: 'SELECT (COUNT(*) = 0) AS n FROM bookings WHERE created_at > NOW()',
    sql: ["UPDATE bookings SET created_at = DATE_SUB(CURDATE(), INTERVAL 1 + (id % 5) DAY) + INTERVAL 10 HOUR WHERE created_at > NOW()"],
  },
  {
    name: 'rate_rules',
    check: "SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'rate_rules'",
    sql: [`CREATE TABLE rate_rules (
      id           INT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      kind         ENUM('holiday','min_nights') NOT NULL,
      name         VARCHAR(120) NULL,
      start_date   DATE NULL,
      end_date     DATE NULL,
      amount       DECIMAL(12,2) NULL,
      room_ids     JSON NULL,
      min_nights   TINYINT UNSIGNED NULL,
      status       ENUM('pending','approved','rejected','off') NOT NULL DEFAULT 'pending',
      requested_by INT UNSIGNED NULL,
      decided_by   INT UNSIGNED NULL,
      decided_at   DATETIME NULL,
      created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_rate_rules_requested FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE SET NULL,
      CONSTRAINT fk_rate_rules_decided FOREIGN KEY (decided_by) REFERENCES users(id) ON DELETE SET NULL,
      INDEX idx_rate_rules_active (kind, status, start_date, end_date)
    ) ENGINE=InnoDB`, "INSERT IGNORE INTO settings (setting_key, setting_value) VALUES ('min_nights', '0')"],
  },
  {
    name: 'bookings.holiday_charge',
    check: hasColumn('bookings', 'holiday_charge'),
    sql: ['ALTER TABLE bookings ADD COLUMN holiday_charge DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER discount'],
  },
  {
    // Admin tracks sales and expenses only; holiday rates and minimum nights need the owner's approval
    name: 'roles.finance_admin',
    check: `SELECT (COALESCE((SELECT JSON_CONTAINS(permissions, '"rates.approve"') FROM roles WHERE name = 'owner'), 1) = 1
             AND COALESCE((SELECT JSON_CONTAINS(permissions, '"rates.request"') FROM roles WHERE name = 'admin'), 1) = 1
             AND COALESCE((SELECT JSON_CONTAINS(permissions, '"rooms.view"') FROM roles WHERE name = 'admin'), 0) = 0) AS n`,
    sql: [
      `UPDATE roles SET permissions = JSON_ARRAY('dashboard.view','bookings.view_all','expenses.view','expenses.manage','reports.view','rates.request')
        WHERE name = 'admin'`,
      `UPDATE roles SET permissions = JSON_ARRAY_APPEND(JSON_ARRAY_APPEND(permissions, '$', 'rates.request'), '$', 'rates.approve')
        WHERE name = 'owner' AND NOT JSON_CONTAINS(permissions, '"rates.approve"')`,
    ],
  },
  {
    name: 'rooms.rate_monthly',
    check: hasColumn('rooms', 'rate_monthly'),
    sql: ['ALTER TABLE rooms ADD COLUMN rate_monthly DECIMAL(12,2) NULL AFTER rate_12h'],
  },
  {
    name: 'bookings.eta_monthly',
    check: hasColumn('bookings', 'eta_hours'),
    sql: [
      "ALTER TABLE bookings MODIFY stay_type ENUM('12h','22h','monthly') NOT NULL DEFAULT '22h'",
      'ALTER TABLE bookings ADD COLUMN eta_hours TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER check_out',
    ],
  },
  {
    name: 'bookings.discount_request',
    check: hasColumn('bookings', 'discount_status'),
    sql: [`ALTER TABLE bookings ADD COLUMN discount_amount DECIMAL(12,2) NULL AFTER holiday_charge,
      ADD COLUMN discount_reason VARCHAR(200) NULL AFTER discount_amount,
      ADD COLUMN discount_status ENUM('pending','approved','rejected') NULL AFTER discount_reason`],
  },
  {
    name: 'booking_extensions',
    check: "SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'booking_extensions'",
    sql: [`CREATE TABLE booking_extensions (
      id             INT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      booking_id     INT UNSIGNED NOT NULL,
      hours          SMALLINT UNSIGNED NOT NULL,
      old_check_out  DATETIME NOT NULL,
      new_check_out  DATETIME NOT NULL,
      amount         DECIMAL(12,2) NOT NULL DEFAULT 0,
      status         ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
      requested_by   INT UNSIGNED NULL,
      decided_by     INT UNSIGNED NULL,
      decided_at     DATETIME NULL,
      created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_ext_booking FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
      CONSTRAINT fk_ext_requested FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE SET NULL,
      CONSTRAINT fk_ext_decided FOREIGN KEY (decided_by) REFERENCES users(id) ON DELETE SET NULL,
      INDEX idx_ext_status (status, booking_id)
    ) ENGINE=InnoDB`],
  },
  {
    name: 'roles.owner_users',
    check: `SELECT COALESCE((SELECT JSON_CONTAINS(permissions, '"users.manage"') FROM roles WHERE name = 'owner'), 1) AS n`,
    sql: [`UPDATE roles SET permissions = JSON_ARRAY_APPEND(permissions, '$', 'users.manage')
        WHERE name = 'owner' AND NOT JSON_CONTAINS(permissions, '"users.manage"')`],
  },
  {
    name: 'payments.maya',
    check: "SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'payments' AND COLUMN_NAME = 'method' AND COLUMN_TYPE LIKE '%maya%'",
    sql: ["ALTER TABLE payments MODIFY method ENUM('cash','gcash','maya','bank_transfer','card','other') NOT NULL DEFAULT 'cash'"],
  },
  {
    name: 'payment_methods',
    check: "SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'payment_methods'",
    sql: [`CREATE TABLE payment_methods (
  id             TINYINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  code           VARCHAR(32)  NOT NULL UNIQUE,     -- gcash | maya | bank_transfer
  label          VARCHAR(60)  NOT NULL,
  account_name   VARCHAR(120) NULL,
  account_number VARCHAR(60)  NULL,
  bank_name      VARCHAR(80)  NULL,
  qr_image       VARCHAR(255) NULL,                -- public /uploads/payment/... path
  is_active      TINYINT(1)   NOT NULL DEFAULT 0,  -- shown to guests only when on
  sort_order     TINYINT UNSIGNED NOT NULL DEFAULT 0,
  updated_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB`, "INSERT INTO payment_methods (code, label, sort_order) VALUES  ('gcash', 'GCash', 1), ('maya', 'Maya', 2), ('bank_transfer', 'Bank transfer', 3)"],
  },
  {
    name: 'payment_proofs',
    check: "SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'payment_proofs'",
    sql: [`CREATE TABLE payment_proofs (
  id            INT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  booking_id    INT UNSIGNED NOT NULL,
  method_code   VARCHAR(32)  NOT NULL,
  amount        DECIMAL(12,2) NOT NULL,            -- the DP the guest was asked to pay
  reference_no  VARCHAR(80)  NOT NULL,             -- normalised: uppercase, no spaces
  image_file    VARCHAR(255) NOT NULL,             -- file name in backend/private/proofs (never public)
  status        ENUM('pending','verified','rejected') NOT NULL DEFAULT 'pending',
  payment_id    INT UNSIGNED NULL,
  decided_by    INT UNSIGNED NULL,
  decided_at    DATETIME NULL,
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_proofs_booking FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
  CONSTRAINT fk_proofs_payment FOREIGN KEY (payment_id) REFERENCES payments(id) ON DELETE SET NULL,
  CONSTRAINT fk_proofs_decided FOREIGN KEY (decided_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_proofs_ref (reference_no),
  INDEX idx_proofs_status (status, booking_id)
) ENGINE=InnoDB`],
  },
  {
    name: 'settings.dp_percent',
    check: "SELECT COUNT(*) AS n FROM settings WHERE setting_key = 'dp_percent'",
    sql: ["INSERT INTO settings (setting_key, setting_value) VALUES ('dp_percent', '50')"],
  },
];

async function main() {
  const conn = await mysql.createConnection({
    host: env.db.host, port: env.db.port, user: env.db.user, password: env.db.password, database: env.db.database,
  });
  for (const step of STEPS) {
    const [[{ n }]] = await conn.query(step.check);
    if (Number(n) > 0) { console.log(`skip   ${step.name}`); continue; }
    for (const stmt of step.sql) await conn.query(stmt);
    console.log(`apply  ${step.name}`);
  }
  await conn.end();
  console.log(`Upgrade finished for "${env.db.database}".`);
}

if (require.main === module) {
  main().catch((e) => { console.error('Upgrade failed:', e.message); process.exit(1); });
}

module.exports = { STEPS, CATEGORIES };
