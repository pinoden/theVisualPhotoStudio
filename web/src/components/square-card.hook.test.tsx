// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buyerVerification, useCardForm, type SquareCard } from "./square-card";

/** Square's card form as the site sees it: the tokens it makes, one after another. */
let tokenize: ReturnType<typeof vi.fn<SquareCard["tokenize"]>>;
/** Square's Google Pay button: whether Google offers it here, what it was attached to, and the totals shown. */
let googlePayOffered: boolean;
let applePayOffered: boolean;
let walletTokenize: ReturnType<typeof vi.fn<() => ReturnType<SquareCard["tokenize"]>>>;
let walletAttachedTo: string[];
let totals: string[];

beforeEach(() => {
  let made = 0;
  tokenize = vi.fn<SquareCard["tokenize"]>(async () => ({ status: "OK", token: `token-${++made}` }));
  const card: SquareCard = { attach: async () => {}, destroy: async () => {}, tokenize };
  // Square's script, already on the page: nothing is loaded.
  googlePayOffered = true;
  applePayOffered = false;
  walletTokenize = vi.fn<() => ReturnType<SquareCard["tokenize"]>>(async () => ({ status: "OK", token: "wallet-token" }));
  walletAttachedTo = [];
  totals = [];
  window.Square = {
    payments: () => ({
      card: async () => card,
      paymentRequest: (options) => {
        totals.push(options.total.amount);
        return { update: (next) => (totals.push(next.total.amount), true) };
      },
      applePay: async () => {
        if (!applePayOffered) throw new Error("Apple Pay is not available");
        return { tokenize: async () => ({ status: "OK", token: "apple-token" }) };
      },
      googlePay: async () => {
        if (!googlePayOffered) throw new Error("Google Pay is not available");
        return { attach: async (selector: string) => { walletAttachedTo.push(selector); }, destroy: async () => {}, tokenize: walletTokenize };
      },
    }),
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ mode: "square", squareApplicationId: "sandbox-app", squareLocationId: "LOC", squareEnvironment: "sandbox" }))),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete window.Square;
});

const verification = buyerVerification({ amountCents: 6800, intent: "CHARGE", name: "Jane Smith", email: "jane@client.test" });

describe("the card form's token for an attempt to pay", () => {
  it("is made once for an attempt and given again to a press after no answer, until the attempt is over", async () => {
    const { result } = renderHook(() => useCardForm(true, "card"));
    await waitFor(() => expect(result.current.ready).toBe(true));

    expect(await result.current.token(verification)).toEqual({ ok: true, token: "token-1" });
    // Pressed again after no answer: the same request goes to Square, and the client's bank is not asked again.
    expect(await result.current.token(verification)).toEqual({ ok: true, token: "token-1" });
    expect(tokenize).toHaveBeenCalledTimes(1);

    act(() => result.current.newAttempt());
    expect(await result.current.token(verification)).toEqual({ ok: true, token: "token-2" });
    expect(tokenize).toHaveBeenCalledTimes(2);
  });

  it("is not kept when Square made none: the next press asks the card form again", async () => {
    tokenize.mockResolvedValueOnce({ status: "Invalid", errors: [{ message: "Card number is not valid" }] });
    const { result } = renderHook(() => useCardForm(true, "card"));
    await waitFor(() => expect(result.current.ready).toBe(true));

    expect(await result.current.token(verification)).toEqual({ ok: false, message: "Card error: Card number is not valid" });
    expect(await result.current.token(verification)).toEqual({ ok: true, token: "token-1" });
    expect(tokenize).toHaveBeenCalledTimes(2);
  });

  it("asks the card form with the payment's verification", async () => {
    const { result } = renderHook(() => useCardForm(true, "card"));
    await waitFor(() => expect(result.current.ready).toBe(true));
    await result.current.token(verification);
    expect(tokenize).toHaveBeenCalledWith(verification);
  });
});

describe("Apple Pay and Google Pay beside the card (question 174)", () => {
  it("is offered where asked for, with the total on screen, and gives Google's token", async () => {
    const { result, rerender } = renderHook(({ cents }) => useCardForm(true, "card", { googlePayContainerId: "google-pay", amountCents: cents }), {
      initialProps: { cents: 8800 },
    });
    await waitFor(() => expect(result.current.offered.googlePay).toBe(true));
    expect(walletAttachedTo).toEqual(["#google-pay"]);
    expect(totals).toEqual(["88.00"]);

    rerender({ cents: 10305 });
    expect(totals).toEqual(["88.00", "103.05"]);

    expect(await result.current.walletToken("googlePay")).toEqual({ ok: true, token: "wallet-token" });
    expect(await result.current.walletToken("googlePay")).toEqual({ ok: true, token: "wallet-token" });
    expect(walletTokenize).toHaveBeenCalledTimes(1);
  });

  it("is not offered where Google refuses it, and the card still works", async () => {
    googlePayOffered = false;
    const { result } = renderHook(() => useCardForm(true, "card", { googlePayContainerId: "google-pay", amountCents: 8800 }));
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.offered.googlePay).toBe(false);
    expect(result.current.problem).toBe("");
    expect(await result.current.walletToken("googlePay")).toEqual({ ok: false, message: "Google Pay is not available right now. Please pay by card." });
  });

  it("is not set up where nobody asked for it", async () => {
    const { result } = renderHook(() => useCardForm(true, "card"));
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(walletAttachedTo).toEqual([]);
    expect(totals).toEqual([]);
  });

  it("says nothing was charged when the client closes Google's sheet", async () => {
    walletTokenize.mockRejectedValueOnce(new Error("closed"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { result } = renderHook(() => useCardForm(true, "card", { googlePayContainerId: "google-pay", amountCents: 8800 }));
    await waitFor(() => expect(result.current.offered.googlePay).toBe(true));
    expect(await result.current.walletToken("googlePay")).toEqual({ ok: false, message: "Google Pay was closed, so nothing was charged." });
  });

  it("offers Apple Pay where Safari can, and never gives one way's token for another", async () => {
    applePayOffered = true;
    const { result } = renderHook(() => useCardForm(true, "card", { googlePayContainerId: "google-pay", amountCents: 8800 }));
    await waitFor(() => expect(result.current.offered).toEqual({ googlePay: true, applePay: true }));
    expect(await result.current.walletToken("applePay")).toEqual({ ok: true, token: "apple-token" });
    // The client pressed Apple Pay, had no answer, then chose the card: the card makes its own token.
    expect(await result.current.token(verification)).toEqual({ ok: true, token: "token-1" });
    expect(await result.current.walletToken("googlePay")).toEqual({ ok: true, token: "wallet-token" });
  });

  it("does not offer Apple Pay where Square refuses it (a domain not registered)", async () => {
    const { result } = renderHook(() => useCardForm(true, "card", { googlePayContainerId: "google-pay", amountCents: 8800 }));
    await waitFor(() => expect(result.current.offered.googlePay).toBe(true));
    expect(result.current.offered.applePay).toBe(false);
    expect(await result.current.walletToken("applePay")).toEqual({ ok: false, message: "Apple Pay is not available right now. Please pay by card." });
  });
});
