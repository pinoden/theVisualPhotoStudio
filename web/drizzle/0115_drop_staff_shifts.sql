-- The attendant's assigned days are retired (2026-12-06): nothing reads or writes staff_shifts since. The Staff
-- Schedule (staff_schedule_shifts, question 163) is another table and stays. Any rows left are dropped with the table.
DROP TABLE "staff_shifts" CASCADE;