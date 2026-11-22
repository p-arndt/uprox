-- Templates become copy-on-apply: a form copies a template's values into the inline
-- fields, and nothing stays linked. Before the cascade loses its template layers,
-- every project and token that uses a template receives the template's values, so
-- its effective config is unchanged. The rules, per field:
--
--   * Scalars (rate limit, budgets, cache TTL, preferred provider): the template value
--     is copied only where the inline column is NULL. An inline value already overrides
--     the template at the same layer, so the copy changes nothing. A copied 0 keeps its
--     meaning. The template's 0 already outranks the layers below it (e.g. a token
--     template with rate 0 shadows the project's rate limit), and the inline 0 does
--     the same. A template NULL (cache TTL, preferred provider) copies nothing.
--   * Provider allowlists: an empty list means "no restriction" and both sides are
--     intersected by the cascade, so the merged list is the intersection of the
--     non-empty lists. An empty side keeps the other. Two non-empty lists that share
--     no provider become the placeholder '' (no provider has that id), which keeps
--     the layer denying everything.
--   * Model allowlists: the same intersection, but patterns may end in "*". Each
--     pair of patterns intersects to the narrower one (or nothing, which becomes the
--     placeholder '' that matches no model, since real model ids are never empty).
--     Matching is case-insensitive, so patterns are compared lowercased.
--
-- The template layer disappears with the template_id columns, so this copy is the
-- only place the links are read.
CREATE FUNCTION "uprox_tmp_intersect_pattern"(x text, y text) RETURNS text
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
	lx text := lower(x);
	ly text := lower(y);
	gx boolean := right(lx, 1) = '*';
	gy boolean := right(ly, 1) = '*';
	px text := CASE WHEN gx THEN left(lx, -1) ELSE lx END;
	py text := CASE WHEN gy THEN left(ly, -1) ELSE ly END;
BEGIN
	IF gx AND gy THEN
		IF starts_with(px, py) THEN RETURN lx; END IF;
		IF starts_with(py, px) THEN RETURN ly; END IF;
		RETURN NULL;
	ELSIF gx THEN
		IF starts_with(ly, px) THEN RETURN ly; END IF;
		RETURN NULL;
	ELSIF gy THEN
		IF starts_with(lx, py) THEN RETURN lx; END IF;
		RETURN NULL;
	END IF;
	IF lx = ly THEN RETURN lx; END IF;
	RETURN NULL;
END
$$;--> statement-breakpoint
CREATE FUNCTION "uprox_tmp_merge_patterns"(inline_list text[], template_list text[]) RETURNS text[]
LANGUAGE plpgsql AS $$
DECLARE
	merged text[] := ARRAY[]::text[];
	a text;
	b text;
	hit text;
BEGIN
	IF template_list IS NULL OR cardinality(template_list) = 0 THEN RETURN inline_list; END IF;
	IF inline_list IS NULL OR cardinality(inline_list) = 0 THEN RETURN template_list; END IF;
	FOREACH a IN ARRAY inline_list LOOP
		FOREACH b IN ARRAY template_list LOOP
			hit := "uprox_tmp_intersect_pattern"(a, b);
			IF hit IS NOT NULL AND NOT (hit = ANY(merged)) THEN
				merged := array_append(merged, hit);
			END IF;
		END LOOP;
	END LOOP;
	IF cardinality(merged) = 0 THEN merged := ARRAY['']::text[]; END IF;
	RETURN merged;
END
$$;--> statement-breakpoint
CREATE FUNCTION "uprox_tmp_merge_exact"(inline_list text[], template_list text[]) RETURNS text[]
LANGUAGE plpgsql AS $$
DECLARE
	merged text[];
BEGIN
	IF template_list IS NULL OR cardinality(template_list) = 0 THEN RETURN inline_list; END IF;
	IF inline_list IS NULL OR cardinality(inline_list) = 0 THEN RETURN template_list; END IF;
	SELECT coalesce(array_agg(DISTINCT v ORDER BY v), ARRAY[]::text[]) INTO merged
		FROM unnest(inline_list) AS v
		WHERE v = ANY(template_list);
	IF cardinality(merged) = 0 THEN merged := ARRAY['']::text[]; END IF;
	RETURN merged;
END
$$;--> statement-breakpoint
UPDATE "project" AS p SET
	"allowed_providers" = "uprox_tmp_merge_exact"(p."allowed_providers", t."allowed_providers"),
	"allowed_models" = "uprox_tmp_merge_patterns"(p."allowed_models", t."allowed_models"),
	"preferred_provider" = coalesce(p."preferred_provider", t."preferred_provider"),
	"rate_limit_per_minute" = coalesce(p."rate_limit_per_minute", t."rate_limit_per_minute"),
	"daily_budget_usd" = coalesce(p."daily_budget_usd", t."daily_budget_usd"),
	"monthly_budget_usd" = coalesce(p."monthly_budget_usd", t."monthly_budget_usd"),
	"cache_ttl_seconds" = coalesce(p."cache_ttl_seconds", t."cache_ttl_seconds")
	FROM "template" AS t
	WHERE t."id" = p."template_id";--> statement-breakpoint
UPDATE "machine_token" AS m SET
	"allowed_providers" = "uprox_tmp_merge_exact"(m."allowed_providers", t."allowed_providers"),
	"allowed_models" = "uprox_tmp_merge_patterns"(m."allowed_models", t."allowed_models"),
	"preferred_provider" = coalesce(m."preferred_provider", t."preferred_provider"),
	"rate_limit_per_minute" = coalesce(m."rate_limit_per_minute", t."rate_limit_per_minute"),
	"daily_budget_usd" = coalesce(m."daily_budget_usd", t."daily_budget_usd"),
	"monthly_budget_usd" = coalesce(m."monthly_budget_usd", t."monthly_budget_usd"),
	"cache_ttl_seconds" = coalesce(m."cache_ttl_seconds", t."cache_ttl_seconds")
	FROM "template" AS t
	WHERE t."id" = m."template_id";--> statement-breakpoint
DROP FUNCTION "uprox_tmp_merge_exact"(text[], text[]);--> statement-breakpoint
DROP FUNCTION "uprox_tmp_merge_patterns"(text[], text[]);--> statement-breakpoint
DROP FUNCTION "uprox_tmp_intersect_pattern"(text, text);--> statement-breakpoint
ALTER TABLE "project" DROP COLUMN "template_id";--> statement-breakpoint
ALTER TABLE "machine_token" DROP COLUMN "template_id";
