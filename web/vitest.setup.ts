import { shiftClock } from "./e2e/clock.cjs";

/**
 * Every test file lives on the day its data is written for (`NOW` in the tests' own world, 2026-11-14), whatever day it
 * is run (the owner, 2026-12-24: "Make sure those tests work the same every day of the year"). Most tests pass their
 * own time; this is for the code they reach that reads the clock itself, such as the years `loadCatalog` lists the
 * holidays of: two tests would have failed from January 1, 2028. The clock is moved, and goes on.
 */
shiftClock(Date.parse("2026-11-14T15:00:00Z") - Date.now());
