-- Question 175: a client's reschedule keeps the booking until a new one paid with its code is confirmed.
-- Codes issued before this were for bookings already released, so false for every row.
ALTER TABLE "promo_codes" ADD COLUMN "releases_origin" boolean DEFAULT false NOT NULL;