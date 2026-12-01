-- A lease made while its property had no units is the whole house's (unitId null). Adding the house's unit later
-- left it there, so the job page, the property's Tenants and Missing info, which look a unit up by its id, read the
-- home as vacant. A units save now moves such leases onto the property's one rentable unit
-- (src/lib/properties/units-write.ts moveWholeHouseLeases); this does the same for the ones already stuck.
-- Same rules: only a property with exactly one rentable unit (house-meter rows such as "HSE (house)" aren't one,
-- property-types.ts isHouseMeterRow) that has a lasting id, and never a lease that would share a night with another
-- lease on that unit or another whole-house lease. Data only, and run twice it changes nothing.
--
-- The old code still serves while this runs, so the properties are locked first, in id order, as a units save or a
-- lease write locks its property before it checks (units-write.ts, tenants/core.ts). A write already under way
-- finishes before the move reads anything, and one that starts after waits for it. One block, so the move reads
-- after the locks are held.
DO $$
BEGIN
  PERFORM 1 FROM "Property"
  WHERE "id" IN (SELECT DISTINCT "propertyId" FROM "Lease" WHERE "unitId" IS NULL)
  ORDER BY "id"
  FOR UPDATE;

  WITH rentable AS (
    SELECT p."id" AS "propertyId",
           u->>'id' AS "unitId",
           NULLIF(btrim(u->>'label'), '') AS "unitLabel",
           count(*) OVER (PARTITION BY p."id") AS n
    FROM "Property" p
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(p."units") = 'array' THEN p."units" ELSE '[]'::jsonb END) AS u
    WHERE coalesce(u->>'label', '') !~* '^\s*hse\y|\(house\)'
  )
  UPDATE "Lease" l
  SET "unitId" = r."unitId", "unitLabel" = r."unitLabel"
  FROM rentable r
  WHERE r.n = 1
    AND r."unitId" IS NOT NULL
    AND r."unitId" <> ''
    AND r."unitId" NOT LIKE 'unit-at-%'
    AND l."propertyId" = r."propertyId"
    AND l."unitId" IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM "Lease" o
      WHERE o."propertyId" = l."propertyId"
        AND o."id" <> l."id"
        AND (o."unitId" = r."unitId" OR o."unitId" IS NULL)
        AND coalesce(o."movesIn", '-infinity'::timestamp) < coalesce(l."movesOut", 'infinity'::timestamp)
        AND coalesce(l."movesIn", '-infinity'::timestamp) < coalesce(o."movesOut", 'infinity'::timestamp)
    );
END
$$;
