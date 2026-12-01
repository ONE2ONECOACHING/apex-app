-- ============================================================================
-- APEX APP — Un client Stripe pour plusieurs clients de l'app (1er décembre 2026)
-- À coller dans Supabase → SQL Editor → Run.
--
-- Un couple ou un duo avec deux comptes dans l'app peut payer avec la même
-- carte (un seul client Stripe). Jusqu'ici, un client Stripe ne pouvait être
-- relié qu'à un seul client de l'app (index unique du 2 novembre 2026) : on
-- retire cette règle. Chacun garde ses propres prélèvements (un « Prélever »
-- par personne, sur la même carte).
--
-- Table réservée aux gérants (règles RLS inchangées). Transaction,
-- relançable sans risque.
-- ============================================================================

begin;

drop index if exists public.facturation_clients_stripe_unique;

create index if not exists facturation_clients_stripe_idx
  on public.facturation_clients (stripe_customer_id)
  where stripe_customer_id is not null;

commit;

-- ── Vérification (lecture seule) ────────────────────────────────────────────
-- Attendu : une seule ligne « facturation_clients_stripe_idx » (plus de
-- « facturation_clients_stripe_unique »).
select indexname from pg_indexes
where schemaname = 'public' and tablename = 'facturation_clients' and indexname like 'facturation_clients_stripe%';
