import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * Every server action, and every route that takes a POST or a PUT, is an address anyone on the internet can send to.
 * Each one therefore finds out who is calling before it does anything, or is one of the few meant for anyone, listed
 * here with what protects it instead. This reads the source and checks both (the code review of 2026-12-04): an action
 * or a route added without the question answered fails here, not on the live site.
 *
 * What is checked is that the question is asked: that the answer is used rightly is for the tests of the function each
 * one calls (`can`, `maySee`, the booking's own token), which are given the caller.
 */

/**
 * The calls that find out who is calling: the first three refuse anyone else themselves. `pendingSecondStep` is the
 * signed-in person who still owes the admin's second step (question 173), or no one.
 */
const ASKS_WHO = ["requireOwner", "requireStaff", "requireUser", "getCurrentUser", "pendingSecondStep"];

interface Open {
  /** The call in it that protects it. */
  calls: string;
  why: string;
}

/** The actions a visitor who is not signed in may call. */
const OPEN_ACTIONS: Record<string, Open> = {
  "src/app/account/actions.ts signInAction": { calls: "limitRate", why: "Signing in: so many tries from one address, and the code goes to the email address." },
  "src/app/book/membership/actions.ts joinMembershipAction": { calls: "limitRate", why: "A visitor buys a membership: so many tries from one address, at the server's price." },
  "src/app/dev/outbox/actions.ts runTasksNowAction": { calls: "mayUseTestTools", why: "The test tools: not found anywhere but on a test server." },
  "src/app/pay/[id]/actions.ts pretendPayAction": { calls: "pretendToPay", why: "The pretend processor's page: refused for a link of a real processor." },
  "src/app/pay/[id]/actions.ts fakePayAction": { calls: "fakePayLink", why: "The temporary Fake Payment button: refused unless the processor is a test one." },
  "src/app/sign/[token]/actions.ts signAction": { calls: "recordSigning", why: "Signing on the studio's iPad: the token in the address is the key, and is used up." },
  "src/components/contact-actions.ts sendMessageAction": { calls: "limitRate", why: "The contact form: so many messages from one address." },
};

/** The routes that take something from a visitor who is not signed in. */
const OPEN_ROUTES: Record<string, Open> = {
  "src/app/account/sign-out/route.ts POST": { calls: "sameSiteRequest", why: "Signing out: only ever takes a session away, and only from the site's own pages." },
  "src/app/admin/website/preview/exit/route.ts POST": { calls: "disable", why: "Leaving the preview: only ever takes a preview away." },
  "src/app/api/bookings/route.ts POST": { calls: "limitRate", why: "A visitor books: so many tries from one address, at the server's price." },
  "src/app/api/code-balance/route.ts POST": { calls: "limitRate", why: "What is left on a code: so many tries from one address." },
  "src/app/api/email-events/route.ts POST": { calls: "verifyEmailEvent", why: "The email service's webhook: its signature is checked." },
  "src/app/api/quote/route.ts POST": { calls: "quoteSelection", why: "A price for the booking screen: it changes nothing." },
  "src/app/api/waitlist/route.ts POST": { calls: "limitRate", why: "Joining the waitlist: so many tries from one address." },
};

const ROOT = process.cwd();

function filesUnder(folder: string): string[] {
  return readdirSync(path.join(ROOT, folder), { withFileTypes: true }).flatMap((entry) => {
    const inside = `${folder}/${entry.name}`;
    if (entry.isDirectory()) return filesUnder(inside);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [inside] : [];
  });
}

interface Entry {
  /** "src/app/account/actions.ts signInAction". */
  key: string;
  /** Every function it calls by name, in itself and in the functions of its own file that it calls. */
  calls: Set<string>;
}

/** The exported functions of a file that `wanted` picks, each with the names it calls. */
function entriesOf(file: string, wanted: (name: string) => boolean): Entry[] {
  const source = ts.createSourceFile(file, readFileSync(path.join(ROOT, file), "utf8"), ts.ScriptTarget.Latest, true);
  const called = (body: ts.Node | undefined): string[] => {
    const names: string[] = [];
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node)) {
        if (ts.isIdentifier(node.expression)) names.push(node.expression.text);
        if (ts.isPropertyAccessExpression(node.expression)) names.push(node.expression.name.text);
      }
      ts.forEachChild(node, visit);
    };
    if (body) visit(body);
    return names;
  };
  const own = new Map<string, string[]>();
  const exported: string[] = [];
  for (const statement of source.statements) {
    const isExported = ts.canHaveModifiers(statement) && (ts.getModifiers(statement) ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      own.set(statement.name.text, called(statement.body));
      if (isExported) exported.push(statement.name.text);
    }
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declaration.name)) continue;
        own.set(declaration.name.text, called(declaration.initializer));
        if (isExported) exported.push(declaration.name.text);
      }
    }
  }
  return exported.filter(wanted).map((name) => {
    const calls = new Set<string>();
    const follow = (names: string[]) => {
      for (const next of names) {
        if (calls.has(next)) continue;
        calls.add(next);
        follow(own.get(next) ?? []);
      }
    };
    follow(own.get(name) ?? []);
    return { key: `${file} ${name}`, calls };
  });
}

const sources = filesUnder("src");
const isAction = (file: string) => /^\s*["']use server["']/.test(readFileSync(path.join(ROOT, file), "utf8"));
const actions = sources.filter(isAction).flatMap((file) => entriesOf(file, () => true));
const routes = sources.filter((file) => file.startsWith("src/app/") && file.endsWith("/route.ts")).flatMap((file) => entriesOf(file, (name) => ["POST", "PUT", "PATCH", "DELETE"].includes(name)));

/** What is wrong with each entry: nothing, when it asks who is calling or is open and calls what protects it. */
function problems(entries: Entry[], open: Record<string, Open>): string[] {
  const found = entries.flatMap((entry) => {
    const listed = open[entry.key];
    if (listed) return entry.calls.has(listed.calls) ? [] : [`${entry.key} is listed as open, protected by ${listed.calls}, which it does not call`];
    return ASKS_WHO.some((name) => entry.calls.has(name)) ? [] : [`${entry.key} does not ask who is calling`];
  });
  const gone = Object.keys(open).filter((key) => !entries.some((entry) => entry.key === key));
  return [...found, ...gone.map((key) => `${key} is listed as open, and is not there`)];
}

describe("who may call (the code review of 2026-12-04)", () => {
  it("every server action asks who is calling, or is listed as open and calls what protects it", () => {
    // Read from the source: were none found, nothing would be checked.
    expect(actions.length).toBeGreaterThan(150);
    expect(problems(actions, OPEN_ACTIONS)).toEqual([]);
  });

  it("every route that takes a POST or a PUT does too", () => {
    expect(routes.length).toBeGreaterThan(10);
    expect(problems(routes, OPEN_ROUTES)).toEqual([]);
  });

  it("is told about an action that forgets", () => {
    const forgetful: Entry = { key: "src/app/new/actions.ts deleteEverythingAction", calls: new Set(["getDb", "formText"]) };
    expect(problems([forgetful], {})).toEqual(["src/app/new/actions.ts deleteEverythingAction does not ask who is calling"]);
    expect(problems([forgetful], { [forgetful.key]: { calls: "limitRate", why: "" } })).toEqual([`${forgetful.key} is listed as open, protected by limitRate, which it does not call`]);
    expect(problems([], { "src/app/old/actions.ts goneAction": { calls: "limitRate", why: "" } })).toEqual(["src/app/old/actions.ts goneAction is listed as open, and is not there"]);
  });
});
