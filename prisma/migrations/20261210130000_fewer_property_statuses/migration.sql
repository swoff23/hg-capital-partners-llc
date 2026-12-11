-- Property status is now Rehabbing, Refinanced or Sold (src/lib/config.ts PROPERTY_STATUSES). The dropped ones move:
-- Refinancing and Flip go to Rehabbing, Stabilized and Hold to Refinanced. Hold and Flip also name a strategy, so a
-- property with no strategy keeps that word there. Data only, and run twice it changes nothing.
UPDATE "Property" SET "strategy" = "status" WHERE "status" IN ('Hold', 'Flip') AND coalesce(btrim("strategy"), '') = '';
UPDATE "Property" SET "status" = 'Rehabbing' WHERE "status" IN ('Refinancing', 'Flip');
UPDATE "Property" SET "status" = 'Refinanced' WHERE "status" IN ('Stabilized', 'Hold');
