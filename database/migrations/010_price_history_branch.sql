-- 010_price_history_branch.sql
-- Add branch context to price history so changes can be viewed per branch.

ALTER TABLE public.price_history
  ADD COLUMN IF NOT EXISTS branch_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'price_history_branch_id_fkey'
  ) THEN
    ALTER TABLE public.price_history
      ADD CONSTRAINT price_history_branch_id_fkey
      FOREIGN KEY (branch_id) REFERENCES public.branches(branch_id)
      ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_price_history_branch_id
  ON public.price_history (branch_id);

CREATE INDEX IF NOT EXISTS idx_price_history_product_branch_created
  ON public.price_history (product_id, branch_id, created_at DESC);
