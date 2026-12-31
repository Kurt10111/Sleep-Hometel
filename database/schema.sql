-- =====================================================================
--  Booking, Expense & Sales Management System — MySQL 8.0+ schema
--  Run with:  mysql -u root -p < database/schema.sql
--  (or `npm run db:migrate` from /backend, which parses DELIMITER blocks)
-- =====================================================================

CREATE DATABASE IF NOT EXISTS bookease
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE bookease;

SET FOREIGN_KEY_CHECKS = 0;
DROP TRIGGER IF EXISTS trg_bookings_no_overlap_ins;
DROP TRIGGER IF EXISTS trg_bookings_no_overlap_upd;
DROP TABLE IF EXISTS audit_logs;
DROP TABLE IF EXISTS bank_deposits;
DROP TABLE IF EXISTS settings;
DROP TABLE IF EXISTS inquiries;
DROP TABLE IF EXISTS expenses;
DROP TABLE IF EXISTS expense_categories;
DROP TABLE IF EXISTS rate_rules;
DROP TABLE IF EXISTS booking_extensions;
DROP TABLE IF EXISTS payment_proofs;
DROP TABLE IF EXISTS payment_methods;
DROP TABLE IF EXISTS payments;
DROP TABLE IF EXISTS bookings;
DROP TABLE IF EXISTS room_images;
DROP TABLE IF EXISTS rooms;
DROP TABLE IF EXISTS users;
DROP TABLE IF EXISTS roles;
SET FOREIGN_KEY_CHECKS = 1;

-- ---------------------------------------------------------------------
-- Roles & permissions (permissions stored as a JSON array of strings;
-- "*" means every permission). Editable by the Superadmin.
-- ---------------------------------------------------------------------
CREATE TABLE roles (
  id           TINYINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  name         VARCHAR(32)  NOT NULL UNIQUE,         -- superadmin | owner | admin | agent
  label        VARCHAR(64)  NOT NULL,
  permissions  JSON         NOT NULL,
  created_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE users (
  id             INT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  role_id        TINYINT UNSIGNED NOT NULL,
  full_name      VARCHAR(120) NOT NULL,
  username       VARCHAR(60)  NOT NULL UNIQUE,
  email          VARCHAR(160) NOT NULL UNIQUE,
  phone          VARCHAR(40)  NULL,
  password_hash  VARCHAR(255) NOT NULL,
  commission_rate DECIMAL(5,2) NOT NULL DEFAULT 0.00,  -- % for agents
  is_active      TINYINT(1)   NOT NULL DEFAULT 1,
  last_login_at  DATETIME     NULL,
  created_by     INT UNSIGNED NULL,
  created_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_users_role       FOREIGN KEY (role_id)    REFERENCES roles(id),
  CONSTRAINT fk_users_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_users_role (role_id),
  INDEX idx_users_active (is_active)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Rooms
-- ---------------------------------------------------------------------
CREATE TABLE rooms (
  id             INT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  code           VARCHAR(20)  NOT NULL UNIQUE,         -- e.g. "R101"
  name           VARCHAR(120) NOT NULL,
  room_type      VARCHAR(60)  NOT NULL DEFAULT 'Standard',
  description    TEXT         NULL,
  amenities      JSON         NULL,                    -- ["Wi-Fi","Aircon",...]
  rate_per_night DECIMAL(12,2) NOT NULL,                -- 22-hour (overnight) stay
  rate_12h       DECIMAL(12,2) NULL,                    -- 12-hour short stay
  rate_monthly   DECIMAL(12,2) NULL,                    -- 30-night monthly stay (NULL = no monthly stays)
  max_occupancy  TINYINT UNSIGNED NOT NULL DEFAULT 2,   -- "good for" (standard) guests
  max_capacity   TINYINT UNSIGNED NULL,                 -- most guests with extra charges (NULL = max_occupancy)
  status         ENUM('available','maintenance','inactive') NOT NULL DEFAULT 'available',
  created_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_rooms_status (status)
) ENGINE=InnoDB;

CREATE TABLE room_images (
  id          INT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  room_id     INT UNSIGNED NOT NULL,
  url         VARCHAR(500) NOT NULL,
  caption     VARCHAR(160) NULL,
  sort_order  SMALLINT     NOT NULL DEFAULT 0,
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_room_images_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
  INDEX idx_room_images_room (room_id, sort_order)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Inquiries (public reservation requests). They never block a room;
-- they become a booking only when Admin/Owner converts them, which runs
-- through the same overlap check as every other booking.
-- ---------------------------------------------------------------------
CREATE TABLE inquiries (
  id            INT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  kind          ENUM('booking','question') NOT NULL DEFAULT 'booking',
  room_id       INT UNSIGNED NULL,
  guest_name    VARCHAR(120) NOT NULL,
  guest_email   VARCHAR(160) NULL,
  guest_phone   VARCHAR(40)  NULL,
  guests_count  TINYINT UNSIGNED NOT NULL DEFAULT 1,
  check_in      DATETIME     NULL,
  check_out     DATETIME     NULL,
  extra_bedding TINYINT UNSIGNED NOT NULL DEFAULT 0,
  notes         TEXT         NULL,
  status        ENUM('new','contacted','converted','declined') NOT NULL DEFAULT 'new',
  booking_id    INT UNSIGNED NULL,
  handled_by    INT UNSIGNED NULL,
  created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_inquiries_room    FOREIGN KEY (room_id)    REFERENCES rooms(id) ON DELETE SET NULL,
  CONSTRAINT fk_inquiries_handler FOREIGN KEY (handled_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT chk_inquiries_dates CHECK (check_out > check_in),
  INDEX idx_inquiries_status (status, created_at)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Bookings
-- Active statuses (block the room): pending, confirmed, checked_in
-- Revenue statuses (count as sales): confirmed, checked_in, checked_out
-- Overlap rule: A.check_in < B.check_out AND A.check_out > B.check_in
--   -> a guest checking out at 12:00 and the next checking in at 12:00 or
--      later on the same day do NOT conflict.
-- ---------------------------------------------------------------------
CREATE TABLE bookings (
  id                 INT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  reference          VARCHAR(20)  NOT NULL UNIQUE,      -- e.g. BK-2611-0001
  room_id            INT UNSIGNED NOT NULL,
  guest_name         VARCHAR(120) NOT NULL,
  guest_email        VARCHAR(160) NULL,
  guest_phone        VARCHAR(40)  NULL,
  guests_count       TINYINT UNSIGNED NOT NULL DEFAULT 1,
  check_in           DATETIME     NOT NULL,
  check_out          DATETIME     NOT NULL,
  eta_hours          TINYINT UNSIGNED NOT NULL DEFAULT 0, -- ETA window: guest may arrive up to N hours late (check_out includes it)
  stay_type          ENUM('12h','22h','monthly') NOT NULL DEFAULT '22h',
  nights             SMALLINT UNSIGNED NOT NULL,          -- 0 for a 12-hour stay
  extra_bedding      TINYINT UNSIGNED NOT NULL DEFAULT 0, -- extra guests given a full bed set
  pets               TINYINT UNSIGNED NOT NULL DEFAULT 0, -- small pets (fee once per stay)
  discount           DECIMAL(12,2) NOT NULL DEFAULT 0,    -- long-stay discount taken off the room charge
  holiday_charge     DECIMAL(12,2) NOT NULL DEFAULT 0,    -- approved holiday rates added to the room charge
  discount_amount    DECIMAL(12,2) NULL,                  -- optional peso discount (agent asks, owner approves)
  discount_reason    VARCHAR(200) NULL,
  discount_status    ENUM('pending','approved','rejected') NULL, -- only an approved discount is taken off the total
  rate_per_night     DECIMAL(12,2) NOT NULL,
  total_amount       DECIMAL(12,2) NOT NULL,
  amount_paid        DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  payment_status     ENUM('unpaid','partial','paid','refunded') NOT NULL DEFAULT 'unpaid',
  status             ENUM('pending','confirmed','checked_in','checked_out','cancelled','no_show') NOT NULL DEFAULT 'pending',
  source             ENUM('walk_in','agent','inquiry','phone','online','other') NOT NULL DEFAULT 'walk_in',
  booked_by_user_id  INT UNSIGNED NULL,                  -- who entered it
  agent_id           INT UNSIGNED NULL,                  -- agent user credited (can see their commission)
  agent_name         VARCHAR(80)  NULL,                  -- typed agent label when there is no agent user (MITCH, GAB...)
  agent_fee          DECIMAL(12,2) NULL,                 -- commission in pesos, set by the owner (NULL = not set)
  commission_released_at DATETIME NULL,                  -- owner marked the commission paid
  commission_expense_id INT UNSIGNED NULL,               -- combined agent_commission expense written on release (FK added below expenses)
  inquiry_id         INT UNSIGNED NULL,
  notes              TEXT NULL,
  cancelled_at       DATETIME NULL,
  created_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_bookings_room     FOREIGN KEY (room_id)           REFERENCES rooms(id),
  CONSTRAINT fk_bookings_booked_by FOREIGN KEY (booked_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_bookings_agent    FOREIGN KEY (agent_id)          REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_bookings_inquiry  FOREIGN KEY (inquiry_id)        REFERENCES inquiries(id) ON DELETE SET NULL,
  CONSTRAINT chk_bookings_dates   CHECK (check_out > check_in),
  CONSTRAINT chk_bookings_paid    CHECK (amount_paid >= 0),
  INDEX idx_bookings_room_dates (room_id, status, check_in, check_out),
  INDEX idx_bookings_checkin (check_in),
  INDEX idx_bookings_agent (agent_id),
  INDEX idx_bookings_booked_by (booked_by_user_id),
  INDEX idx_bookings_status (status)
) ENGINE=InnoDB;

ALTER TABLE inquiries
  ADD CONSTRAINT fk_inquiries_booking FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE SET NULL;

-- Payment ledger (down-payments, balances, refunds)
CREATE TABLE booking_extensions (
  id             INT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  booking_id     INT UNSIGNED NOT NULL,
  hours          SMALLINT UNSIGNED NOT NULL,            -- extra hours (a night = 24)
  old_check_out  DATETIME NOT NULL,
  new_check_out  DATETIME NOT NULL,
  amount         DECIMAL(12,2) NOT NULL DEFAULT 0,      -- added to the total once approved
  status         ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  requested_by   INT UNSIGNED NULL,
  decided_by     INT UNSIGNED NULL,
  decided_at     DATETIME NULL,
  created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_ext_booking FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
  CONSTRAINT fk_ext_requested FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_ext_decided FOREIGN KEY (decided_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_ext_status (status, booking_id)
) ENGINE=InnoDB;

CREATE TABLE payments (
  id           INT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  booking_id   INT UNSIGNED NOT NULL,
  amount       DECIMAL(12,2) NOT NULL,               -- negative = refund
  method       ENUM('cash','gcash','maya','bank_transfer','card','other') NOT NULL DEFAULT 'cash',
  kind         ENUM('down_payment','balance','full','refund') NOT NULL DEFAULT 'down_payment',
  reference_no VARCHAR(80) NULL,
  paid_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  received_by  INT UNSIGNED NULL,
  CONSTRAINT fk_payments_booking  FOREIGN KEY (booking_id)  REFERENCES bookings(id) ON DELETE CASCADE,
  CONSTRAINT fk_payments_received FOREIGN KEY (received_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_payments_booking (booking_id),
  INDEX idx_payments_paid_at (paid_at)
) ENGINE=InnoDB;

-- Online down payment: methods the superadmin turns on, and the receipts guests upload
CREATE TABLE payment_methods (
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
) ENGINE=InnoDB;

CREATE TABLE payment_proofs (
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
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Expenses
-- ---------------------------------------------------------------------
CREATE TABLE expense_categories (
  id     TINYINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  code   VARCHAR(32)  NOT NULL UNIQUE,   -- general | food | utilities | salary | agent_commission
  name   VARCHAR(80)  NOT NULL,
  hint   VARCHAR(200) NULL
) ENGINE=InnoDB;

CREATE TABLE expenses (
  id              INT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  category_id     TINYINT UNSIGNED NOT NULL,
  subcategory     VARCHAR(80)  NULL,          -- e.g. "Electricity", "Laundry", "Repairs"
  expense_date    DATE         NOT NULL,
  amount          DECIMAL(12,2) NOT NULL,
  payment_method  ENUM('cash','gcash','bank_transfer','card','check','other') NOT NULL DEFAULT 'cash',
  payee           VARCHAR(120) NULL,
  receipt_ref     VARCHAR(120) NULL,
  notes           TEXT NULL,
  room_id         INT UNSIGNED NULL,
  recorded_by     INT UNSIGNED NULL,
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_expenses_category FOREIGN KEY (category_id) REFERENCES expense_categories(id),
  CONSTRAINT fk_expenses_room     FOREIGN KEY (room_id)     REFERENCES rooms(id) ON DELETE SET NULL,
  CONSTRAINT fk_expenses_user     FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT chk_expenses_amount  CHECK (amount > 0),
  INDEX idx_expenses_date (expense_date),
  INDEX idx_expenses_category_date (category_id, expense_date)
) ENGINE=InnoDB;

ALTER TABLE bookings ADD CONSTRAINT fk_bookings_commission_expense
  FOREIGN KEY (commission_expense_id) REFERENCES expenses(id) ON DELETE SET NULL;

-- Bank deposits recorded by the owner (Cash in Bank)
CREATE TABLE bank_deposits (
  id           INT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  deposit_date DATE NOT NULL,
  amount       DECIMAL(12,2) NOT NULL,
  notes        VARCHAR(255) NULL,
  recorded_by  INT UNSIGNED NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_deposits_user FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT chk_deposits_amount CHECK (amount > 0),
  INDEX idx_deposits_date (deposit_date)
) ENGINE=InnoDB;

-- Holiday rates (+ pesos per night between two dates) and minimum-nights changes.
-- Admin requests them (status 'pending'); they only count once the owner approves.
CREATE TABLE rate_rules (
  id           INT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  kind         ENUM('holiday','min_nights') NOT NULL,
  name         VARCHAR(120) NULL,
  start_date   DATE NULL,
  end_date     DATE NULL,                              -- inclusive: the last holiday night
  amount       DECIMAL(12,2) NULL,                     -- holiday: added per night
  room_ids     JSON NULL,                              -- NULL = every room
  min_nights   TINYINT UNSIGNED NULL,                  -- min_nights: the new minimum (0 = none)
  status       ENUM('pending','approved','rejected','off') NOT NULL DEFAULT 'pending',
  requested_by INT UNSIGNED NULL,
  decided_by   INT UNSIGNED NULL,
  decided_at   DATETIME NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_rate_rules_requested FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_rate_rules_decided FOREIGN KEY (decided_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_rate_rules_active (kind, status, start_date, end_date)
) ENGINE=InnoDB;


-- ---------------------------------------------------------------------
-- System settings & audit trail
-- ---------------------------------------------------------------------
CREATE TABLE settings (
  setting_key   VARCHAR(64) PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_by    INT UNSIGNED NULL,
  updated_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_settings_user FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE audit_logs (
  id          BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  user_id     INT UNSIGNED NULL,
  action      VARCHAR(64)  NOT NULL,          -- e.g. booking.create
  entity      VARCHAR(40)  NOT NULL,
  entity_id   VARCHAR(40)  NULL,
  details     JSON NULL,
  ip_address  VARCHAR(64)  NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_audit_created (created_at),
  INDEX idx_audit_entity (entity, entity_id)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Database-level double-booking guard.
-- The API already locks the room row (SELECT ... FOR UPDATE) and checks
-- overlap inside a transaction; these triggers are the last line of
-- defence against any write that bypasses the service layer.
-- ---------------------------------------------------------------------
DELIMITER $$

CREATE TRIGGER trg_bookings_no_overlap_ins
BEFORE INSERT ON bookings
FOR EACH ROW
BEGIN
  IF NEW.status IN ('pending','confirmed','checked_in') AND EXISTS (
      SELECT 1 FROM bookings b
       WHERE b.room_id = NEW.room_id
         AND b.status IN ('pending','confirmed','checked_in')
         AND b.check_in  < NEW.check_out
         AND b.check_out > NEW.check_in
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'DOUBLE_BOOKING: room already booked for the selected dates';
  END IF;
END$$

CREATE TRIGGER trg_bookings_no_overlap_upd
BEFORE UPDATE ON bookings
FOR EACH ROW
BEGIN
  IF NEW.status IN ('pending','confirmed','checked_in') AND EXISTS (
      SELECT 1 FROM bookings b
       WHERE b.room_id = NEW.room_id
         AND b.id <> NEW.id
         AND b.status IN ('pending','confirmed','checked_in')
         AND b.check_in  < NEW.check_out
         AND b.check_out > NEW.check_in
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'DOUBLE_BOOKING: room already booked for the selected dates';
  END IF;
END$$

DELIMITER ;

-- ---------------------------------------------------------------------
-- Reference data (users / rooms are seeded by `npm run db:seed` so that
-- passwords get proper bcrypt hashes)
-- ---------------------------------------------------------------------
INSERT INTO roles (name, label, permissions) VALUES
 ('superadmin', 'Superadmin', JSON_ARRAY('*')),
 ('owner', 'Owner', JSON_ARRAY(
    'dashboard.view','reports.view','bookings.view_all','bookings.create','bookings.update','bookings.approve','bookings.cancel',
    'rooms.view','rooms.manage','expenses.view','expenses.manage','inquiries.manage','users.view','users.manage','payments.record','commissions.manage',
    'rates.request','rates.approve')),
 ('admin', 'Admin', JSON_ARRAY(
    'dashboard.view','bookings.view_all','expenses.view','expenses.manage','reports.view','rates.request')),
 ('agent', 'Agent', JSON_ARRAY(
    'dashboard.view','bookings.view_own','bookings.create','bookings.update_own','bookings.cancel_own','rooms.view'));

INSERT INTO expense_categories (code, name, hint) VALUES
 ('general',          'General',           'Laundry, transport, supplies, small repairs'),
 ('food',             'Food',              'Snacks, meals, drinking water'),
 ('utilities',        'Bills & Utilities', 'Electricity, water, internet, LPG'),
 ('salary',           'Salary',            'Staff wages released by the owner'),
 ('agent_commission', 'Agent Commission',  'Agent commissions released by the owner');

INSERT INTO settings (setting_key, setting_value) VALUES
 ('business_name', 'Sleep Hometel - Naga City'),
 ('currency', 'PHP'),
 ('default_check_in_time', '14:00'),
 ('default_check_out_time', '12:00'),
 ('down_payment_percent', '30'),
 ('contact_phone', '0994 415 9007 (DITO)'),
 ('address', '42 Peñafrancia Ave., Naga City 4400'),
 ('map_location', '13.629411214580783,123.19050026930908'), -- exact map pin: latitude,longitude
 ('tiktok', 'Sleep Hometel - Naga City'),
 ('tiktok_url', 'https://www.tiktok.com/@sleep.hometel.nag'),
 ('facebook_url', 'https://www.facebook.com/profile.php?id=61594716938873'),
 ('extra_pax_fee', '150'),
 ('extra_bedding_fee', '280'),
 ('extension_hour_fee', '150'),
 ('security_deposit', '200'),
 ('pet_fee', '150'),
 ('long_stay_discount_percent', '10'),
 ('min_nights', '0'),
 ('long_stay_min_nights', '3'),
 ('monthly_target_sales', '210000'),
 ('dp_percent', '50');

INSERT INTO payment_methods (code, label, sort_order) VALUES
 ('gcash', 'GCash', 1), ('maya', 'Maya', 2), ('bank_transfer', 'Bank transfer', 3);
