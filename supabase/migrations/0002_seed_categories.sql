-- Seed system default categories for CHELAV
INSERT INTO public.categories (user_id, name, kind, icon, is_system, sort_order)
VALUES
  -- Expense categories
  (NULL, 'Food & Dining', 'expense', 'utensils', TRUE, 10),
  (NULL, 'Fuel', 'expense', 'fuel', TRUE, 20),
  (NULL, 'Transportation', 'expense', 'car', TRUE, 30),
  (NULL, 'Shopping', 'expense', 'shopping-bag', TRUE, 40),
  (NULL, 'Education & Work', 'expense', 'book-open', TRUE, 50),
  (NULL, 'Bills & Utilities', 'expense', 'receipt', TRUE, 60),
  (NULL, 'Entertainment', 'expense', 'film', TRUE, 70),
  (NULL, 'Healthcare', 'expense', 'heart-pulse', TRUE, 80),
  (NULL, 'Financial', 'expense', 'landmark', TRUE, 90),
  (NULL, 'Personal', 'expense', 'user', TRUE, 100),
  (NULL, 'Personal Transfer', 'expense', 'arrow-up-right', TRUE, 110),
  (NULL, 'Needs Review', 'expense', 'help-circle', TRUE, 120),
  (NULL, 'Uncategorised', 'expense', 'circle-dashed', TRUE, 130),

  -- Income categories
  (NULL, 'Salary', 'income', 'briefcase', TRUE, 200),
  (NULL, 'Freelancing', 'income', 'laptop', TRUE, 210),
  (NULL, 'Business Income', 'income', 'building-2', TRUE, 220),
  (NULL, 'Interest Received', 'income', 'percent', TRUE, 230),
  (NULL, 'Cashback', 'income', 'sparkles', TRUE, 240),
  (NULL, 'Refund', 'income', 'rotate-ccw', TRUE, 250),
  (NULL, 'Gifts Received', 'income', 'gift', TRUE, 260),
  (NULL, 'Transfer / Reimbursement', 'income', 'arrow-down-left', TRUE, 270),
  (NULL, 'Other Income', 'income', 'plus-circle', TRUE, 280),

  -- Transfer / Internal
  (NULL, 'Internal Transfer', 'transfer', 'arrow-left-right', TRUE, 300),
  (NULL, 'UPI Lite Top-up', 'transfer', 'wallet', TRUE, 310),
  (NULL, 'Cash Withdrawal', 'transfer', 'banknote', TRUE, 320),
  (NULL, 'Cash Deposit', 'transfer', 'piggy-bank', TRUE, 330)
ON CONFLICT DO NOTHING;
