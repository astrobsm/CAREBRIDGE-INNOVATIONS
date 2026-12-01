-- ============================================================================
-- Medication chart merge, on the server
--
-- A day's medication chart (medication_charts, one row per patient per day:
-- mar-<patientId>-<yyyy-MM-dd>) is written whole by every device. Since
-- PR #77 the app merges before it writes (src/domains/medications/chartMerge.ts:
-- read the cloud row, merge, upsert), but a write landing between that read
-- and the upsert could still be overwritten: a dose recorded on one device
-- came back as overdue minutes later.
--
-- public.merge_medication_chart(p_row jsonb) RETURNS jsonb does the read and
-- the write in ONE transaction, holding the row lock (SELECT ... FOR UPDATE):
--   - no row yet: p_row is inserted (only the columns it carries; defaults
--     for the rest). Two first writes at once: the loser merges into the
--     winner's row instead of failing.
--   - a row: the two copies are merged with the same rules as mergeCharts:
--       administrations   union by id; the same administration on both keeps
--                         the later version (its own updatedAt, else
--                         createdAt); sorted by createdAt.
--       scheduled rows    union by id; the same row keeps the newer copy's
--                         fields (the row's own updatedAt / updated_at when
--                         BOTH copies of it carry one, else the chart-level
--                         newer copy); an end on either copy stays (the
--                         earlier endDate).
--       duplicate rows    two rows for one prescription line (prescriptionId
--                         + medicationId, else + the medication name) become
--                         one: the smaller id stays, the doses given on the
--                         others are moved onto it; it ends only if every
--                         copy of it ended.
--       other columns     from the newer copy (updated_at; a tie goes to
--                         p_row, the device's copy, as mergeCharts does).
--       totals            total_administered and compliance_rate recomputed;
--                         total_scheduled is the newer copy's (it depends on
--                         the device's local day, so the app recomputes it
--                         when it stores the result).
--     The keys INSIDE the jsonb arrays are camelCase (the app converts only
--     the top-level keys to snake_case), so the merge reads id, updatedAt,
--     createdAt, endDate, prescriptionId, medicationId, medicationName,
--     scheduledMedicationId and status.
--   - returns the row as stored (after any trigger), which the app merges
--     into the device's copy.
--
-- ACCESS
--   SECURITY INVOKER: the caller's own RLS policies on medication_charts
--   (members-only, or hospital-scoped once
--   supabase/manual/20261020100000_hospital_scoping.sql is applied) decide
--   what it may read, lock, insert and update; the function gets no rights
--   the caller lacks. A chart the caller cannot see is refused (42501), never
--   overwritten. EXECUTE: authenticated only (revoked from PUBLIC and anon).
--
-- The app calls it for every chart upload, and keeps the old read-merge-upsert
-- while this function is missing (PostgREST PGRST202), so the app works
-- before and after this is run.
--
-- Idempotent (CREATE OR REPLACE; grants re-applied) — safe to run and to
-- re-run. No table, column, policy or trigger is changed. Run by hand in the
-- Supabase SQL editor.
-- ============================================================================

-- A timestamp held in a jsonb value, in milliseconds since 1970 (what the
-- app's ms() gives): a number as it is, an ISO string parsed, anything else
-- (missing, null, '', unparseable) 0.
CREATE OR REPLACE FUNCTION public.app_chart_ms(v jsonb)
RETURNS double precision
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  s  text;
  t  double precision;
BEGIN
  IF v IS NULL THEN RETURN 0; END IF;
  IF jsonb_typeof(v) = 'number' THEN
    t := (v #>> '{}')::double precision;
    RETURN CASE WHEN t = 'NaN'::double precision OR t IN ('Infinity'::double precision, '-Infinity'::double precision) THEN 0 ELSE t END;
  END IF;
  IF jsonb_typeof(v) <> 'string' THEN RETURN 0; END IF;
  s := btrim(v #>> '{}');
  -- Postgres accepts words JavaScript's Date does not.
  IF s = '' OR lower(s) IN ('now', 'today', 'tomorrow', 'yesterday', 'epoch', 'infinity', '+infinity', '-infinity', 'allballs') THEN
    RETURN 0;
  END IF;
  t := extract(epoch FROM s::timestamptz) * 1000;
  RETURN CASE WHEN t = 'NaN'::double precision OR t IN ('Infinity'::double precision, '-Infinity'::double precision) THEN 0 ELSE t END;
EXCEPTION WHEN others THEN
  RETURN 0;
END $$;

CREATE OR REPLACE FUNCTION public.merge_medication_chart(p_row jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id       text := p_row->>'id';
  v_cur      jsonb;
  v_out      jsonb;
  v_cols     text;
  v_attempt  integer := 0;
  v_p_newer  boolean;
  v_newer    jsonb;
  v_older    jsonb;
  v_rows     jsonb;
  v_moved    jsonb;
  v_admins   jsonb;
  v_given    integer;
  v_sched    numeric;
  v_stamp    jsonb;
  v_merged   jsonb;
BEGIN
  IF p_row IS NULL OR jsonb_typeof(p_row) <> 'object' OR COALESCE(v_id, '') = '' THEN
    RAISE EXCEPTION 'merge_medication_chart: p_row must be a chart object with an id' USING ERRCODE = '22023';
  END IF;

  -- ── Lock the row, or insert it ────────────────────────────────────────────
  LOOP
    v_attempt := v_attempt + 1;
    SELECT to_jsonb(c) INTO v_cur
      FROM public.medication_charts c
     WHERE c.id = v_id
       FOR UPDATE;
    EXIT WHEN FOUND;

    -- No row (that this caller can see): insert the columns p_row carries.
    SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum) INTO v_cols
      FROM pg_attribute a
     WHERE a.attrelid = 'public.medication_charts'::regclass
       AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''
       AND p_row ? a.attname::text;
    EXECUTE format(
      'INSERT INTO public.medication_charts AS t (%1$s) '
      'SELECT %1$s FROM jsonb_populate_record(NULL::public.medication_charts, $1) '
      'ON CONFLICT (id) DO NOTHING RETURNING to_jsonb(t)', v_cols)
      INTO v_out USING p_row;
    IF v_out IS NOT NULL THEN
      RETURN v_out;
    END IF;
    -- Someone else inserted it first: lock theirs and merge (once). Still not
    -- visible: the row exists but this caller's policies hide it.
    IF v_attempt >= 2 THEN
      RAISE EXCEPTION 'merge_medication_chart: chart % exists but this user cannot read or change it', v_id
        USING ERRCODE = '42501';
    END IF;
  END LOOP;

  -- ── Which copy is newer (chart level) ─────────────────────────────────────
  -- mergeCharts(local = p_row, remote = stored row): the stored row is newer
  -- only when its updated_at is strictly later.
  v_p_newer := NOT (public.app_chart_ms(v_cur->'updated_at') > public.app_chart_ms(p_row->'updated_at'));
  IF v_p_newer THEN v_newer := p_row; v_older := v_cur;
  ELSE              v_newer := v_cur; v_older := p_row;
  END IF;

  -- ── Scheduled rows ────────────────────────────────────────────────────────
  WITH
  copies AS (
    SELECT 0 AS copy, CASE WHEN jsonb_typeof(v_newer->'scheduled_medications') = 'array'
                           THEN v_newer->'scheduled_medications' ELSE '[]'::jsonb END AS arr
    UNION ALL
    SELECT 1, CASE WHEN jsonb_typeof(v_older->'scheduled_medications') = 'array'
                   THEN v_older->'scheduled_medications' ELSE '[]'::jsonb END
  ),
  occ AS (   -- every copy of every row (copy 0 = the newer chart)
    SELECT c.copy, x.i AS pos, x.e AS r, x.e->>'id' AS id,
           public.app_chart_ms(COALESCE(x.e->'updatedAt', x.e->'updated_at')) AS stamp,
           COALESCE(x.e->'endDate', x.e->'end_date') AS end_v
      FROM copies c, jsonb_array_elements(c.arr) WITH ORDINALITY AS x(e, i)
     WHERE jsonb_typeof(x.e) = 'object' AND COALESCE(x.e->>'id', '') <> ''
  ),
  ranked AS (
    SELECT o.*,
           bool_and(o.stamp <> 0) OVER (PARTITION BY o.id) AS all_stamped,
           min(o.copy * 1000000 + o.pos) OVER (PARTITION BY o.id) AS ord
      FROM occ o
  ),
  pick AS (  -- one copy per id: the row-level newer when every copy has a stamp, else the newer chart's
    SELECT DISTINCT ON (id) id, r, ord
      FROM ranked
     ORDER BY id,
              CASE WHEN all_stamped THEN stamp ELSE 0 END DESC,
              copy ASC,
              CASE WHEN copy = 0 THEN -pos ELSE pos END ASC
  ),
  id_end AS (  -- the earliest end any copy of the row has
    SELECT id, (array_agg(end_v ORDER BY public.app_chart_ms(end_v)))[1] AS e
      FROM occ
     WHERE public.app_chart_ms(end_v) <> 0
     GROUP BY id
  ),
  unioned AS (
    SELECT p.id, p.ord,
           CASE WHEN ie.e IS NOT NULL
                 AND public.app_chart_ms(ie.e) <> public.app_chart_ms(COALESCE(p.r->'endDate', p.r->'end_date'))
                THEN jsonb_set(p.r, ARRAY[CASE WHEN p.r ? 'end_date' AND NOT p.r ? 'endDate' THEN 'end_date' ELSE 'endDate' END], ie.e)
                ELSE p.r END AS r
      FROM pick p
      LEFT JOIN id_end ie USING (id)
  ),
  lined AS (   -- the prescription line a row charts
    SELECT u.*,
           COALESCE(u.r->>'prescriptionId', 'undefined') || '|' ||
           COALESCE(NULLIF(u.r->>'medicationId', ''),
                    'name:' || lower(btrim(COALESCE(u.r->>'medicationName', ''), E' \t\r\n'))) AS line
      FROM unioned u
  ),
  grp AS (
    SELECT l.*,
           first_value(l.id) OVER (PARTITION BY l.line ORDER BY l.id COLLATE "C") AS keep_id,
           count(*) OVER (PARTITION BY l.line) AS n,
           bool_and(COALESCE(l.r->>'endDate', l.r->>'end_date', '') <> '') OVER (PARTITION BY l.line) AS all_ended
      FROM lined l
  ),
  line_end AS (
    SELECT line,
           (array_agg(COALESCE(r->'endDate', r->'end_date')
                      ORDER BY public.app_chart_ms(COALESCE(r->'endDate', r->'end_date'))))[1] AS e
      FROM grp
     WHERE public.app_chart_ms(COALESCE(r->'endDate', r->'end_date')) <> 0
     GROUP BY line
  ),
  kept AS (    -- one row per line: the smaller id; it ends only when every copy ended
    SELECT g.id, g.ord,
           CASE WHEN g.n > 1 AND g.all_ended AND le.e IS NOT NULL
                 AND public.app_chart_ms(le.e) <> public.app_chart_ms(COALESCE(g.r->'endDate', g.r->'end_date'))
                THEN jsonb_set(g.r, ARRAY[CASE WHEN g.r ? 'end_date' AND NOT g.r ? 'endDate' THEN 'end_date' ELSE 'endDate' END], le.e)
                ELSE g.r END AS r
      FROM grp g
      LEFT JOIN line_end le USING (line)
     WHERE g.id = g.keep_id
  )
  SELECT COALESCE((SELECT jsonb_agg(k.r ORDER BY k.ord) FROM kept k), '[]'::jsonb),
         COALESCE((SELECT jsonb_object_agg(g.id, g.keep_id) FROM grp g WHERE g.id <> g.keep_id), '{}'::jsonb)
    INTO v_rows, v_moved;

  -- ── Administrations ───────────────────────────────────────────────────────
  WITH
  copies AS (  -- older first, as mergeCharts iterates
    SELECT 0 AS copy, CASE WHEN jsonb_typeof(v_older->'administrations') = 'array'
                           THEN v_older->'administrations' ELSE '[]'::jsonb END AS arr
    UNION ALL
    SELECT 1, CASE WHEN jsonb_typeof(v_newer->'administrations') = 'array'
                   THEN v_newer->'administrations' ELSE '[]'::jsonb END
  ),
  occ AS (
    SELECT c.copy * 1000000 + x.i AS pos, x.e AS a, x.e->>'id' AS id,
           CASE WHEN public.app_chart_ms(COALESCE(x.e->'updatedAt', x.e->'updated_at')) <> 0
                THEN public.app_chart_ms(COALESCE(x.e->'updatedAt', x.e->'updated_at'))
                ELSE public.app_chart_ms(COALESCE(x.e->'createdAt', x.e->'created_at')) END AS stamp
      FROM copies c, jsonb_array_elements(c.arr) WITH ORDINALITY AS x(e, i)
     WHERE jsonb_typeof(x.e) = 'object' AND COALESCE(x.e->>'id', '') <> ''
  ),
  firsts AS (SELECT id, min(pos) AS first_pos FROM occ GROUP BY id),
  win AS (     -- the later version; a tie keeps the one seen first
    SELECT DISTINCT ON (id) id, a FROM occ ORDER BY id, stamp DESC, pos ASC
  )
  SELECT COALESCE(jsonb_agg(
           CASE WHEN v_moved ? (w.a->>'scheduledMedicationId')
                THEN jsonb_set(w.a, '{scheduledMedicationId}', v_moved->(w.a->>'scheduledMedicationId'))
                ELSE w.a END
           ORDER BY public.app_chart_ms(COALESCE(w.a->'createdAt', w.a->'created_at')), f.first_pos), '[]'::jsonb)
    INTO v_admins
    FROM win w
    JOIN firsts f USING (id);

  -- ── Totals ────────────────────────────────────────────────────────────────
  SELECT count(*) INTO v_given
    FROM jsonb_array_elements(v_admins) e
   WHERE e->>'status' IN ('given', 'self_administered');
  v_sched := CASE WHEN jsonb_typeof(v_newer->'total_scheduled') = 'number' THEN (v_newer->>'total_scheduled')::numeric
                  WHEN jsonb_typeof(v_older->'total_scheduled') = 'number' THEN (v_older->>'total_scheduled')::numeric
             END;

  v_stamp := CASE WHEN public.app_chart_ms(v_newer->'updated_at') <> 0 THEN v_newer->'updated_at'
                  WHEN public.app_chart_ms(v_older->'updated_at') <> 0 THEN v_older->'updated_at'
                  ELSE to_jsonb(now()) END;

  -- ── The merged row ────────────────────────────────────────────────────────
  v_merged := v_cur || CASE WHEN v_p_newer THEN p_row ELSE '{}'::jsonb END;
  v_merged := v_merged || jsonb_build_object(
    'id', v_id,
    'scheduled_medications', v_rows,
    'administrations', v_admins,
    'total_administered', v_given,
    'updated_at', v_stamp);
  IF v_sched IS NOT NULL THEN
    v_merged := v_merged || jsonb_build_object(
      'total_scheduled', v_sched,
      'compliance_rate', CASE WHEN v_sched > 0 THEN LEAST(100, round(v_given / v_sched * 100)) ELSE 0 END);
  END IF;

  SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum) INTO v_cols
    FROM pg_attribute a
   WHERE a.attrelid = 'public.medication_charts'::regclass
     AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''
     AND a.attname <> 'id';
  EXECUTE format(
    'UPDATE public.medication_charts AS t SET (%1$s) = '
    '(SELECT %1$s FROM jsonb_populate_record(NULL::public.medication_charts, $1)) '
    'WHERE t.id = $2 RETURNING to_jsonb(t)', v_cols)
    INTO v_out USING v_merged, v_id;
  RETURN v_out;
END $$;

COMMENT ON FUNCTION public.merge_medication_chart(jsonb) IS
  'Merge a device''s copy of a medication chart into the stored row under a row lock (same rules as the app''s mergeCharts); insert when absent. SECURITY INVOKER: the caller''s RLS applies. Returns the stored row.';

REVOKE ALL ON FUNCTION public.app_chart_ms(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_chart_ms(jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.app_chart_ms(jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.merge_medication_chart(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.merge_medication_chart(jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.merge_medication_chart(jsonb) TO authenticated;

-- PostgREST finds the new function without waiting for its schema cache.
NOTIFY pgrst, 'reload schema';

-- Read-only check (shown in the SQL editor's results). Expected, one row each:
--   merge_medication_chart  security_definer false  anon false  authenticated true
--   app_chart_ms            security_definer false  anon false  authenticated true
-- and medication_charts_present true.
SELECT p.proname                                          AS function,
       p.prosecdef                                        AS security_definer,
       has_function_privilege('anon', p.oid, 'EXECUTE')   AS anon_can_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can_execute,
       to_regclass('public.medication_charts') IS NOT NULL AS medication_charts_present
  FROM pg_proc p
 WHERE p.pronamespace = 'public'::regnamespace
   AND p.proname IN ('merge_medication_chart', 'app_chart_ms')
 ORDER BY p.proname;
