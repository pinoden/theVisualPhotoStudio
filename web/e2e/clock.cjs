// The browser tests' clock. Every run lives on the same day, whatever the calendar says (the owner, 2026-12-24: "Make
// sure those tests work the same every day of the year"): playwright.config.ts works out how far that day is from now,
// and `shiftClock` moves the clock by it. It moves, and does not stop: a minute lasts a minute.
//
// The tests' server loads this file before anything else (NODE_OPTIONS), so the site, Next.js's own caches and the
// embedded database, which asks JavaScript for the time, agree. Every page the tests open runs `shiftClock` first
// (e2e/test.ts). The tests themselves ask `now()` (e2e/helpers.ts).

/** Sent to the browser as text: it uses nothing from outside itself. */
function shiftClock(offset) {
  if (globalThis.__clockShifted) return;
  Object.defineProperty(globalThis, "__clockShifted", { value: true });
  const Real = Date;
  const realNow = Real.now;
  const now = () => realNow() + offset;
  function ShiftedDate(...args) {
    if (new.target === undefined) return new Real(now()).toString();
    return Reflect.construct(Real, args.length === 0 ? [now()] : args, new.target);
  }
  const properties = Object.getOwnPropertyDescriptors(Real);
  properties.now.value = now;
  Object.defineProperties(ShiftedDate, properties);
  Object.defineProperty(Real.prototype, "constructor", { value: ShiftedDate, writable: true, configurable: true });
  globalThis.Date = ShiftedDate;
  // Next.js and React also read the time as this plus `performance.now()`, and compare it with the time above.
  Object.defineProperty(performance, "timeOrigin", { value: performance.timeOrigin + offset, configurable: true });
}

module.exports = { shiftClock };

const offset = Number(process.env.E2E_CLOCK_OFFSET);
if (process.env.E2E_CLOCK_PRELOAD === "1" && Number.isFinite(offset)) shiftClock(offset);
