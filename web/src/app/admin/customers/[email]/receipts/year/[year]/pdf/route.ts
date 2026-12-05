import { getDb } from "@/db/client";
import { normalizeEmail } from "@/server/auth";
import { recordCustomerView } from "@/server/customer-views";
import { maySeeReceipts, pdfResponse } from "@/server/downloads";
import { yearPdf } from "@/server/receipt-pdf";
import { loadReceipts, yearStatement } from "@/server/receipts";
import { getCurrentUser } from "@/server/session";
import { loadBusiness } from "@/server/website";

/**
 * GET /admin/customers/<email>/receipts/year/<year>/pdf: every receipt of one
 * of a customer's calendar years in one file, for an owner, or a member of the
 * team who may see customers and money. Anyone else gets "not found".
 */
export async function GET(_request: Request, context: RouteContext<"/admin/customers/[email]/receipts/year/[year]/pdf">) {
  const { email: segment, year } = await context.params;
  const user = await getCurrentUser();
  const email = normalizeEmail(decodeURIComponent(segment));
  const db = await getDb();
  if (!user || !(await maySeeReceipts(db, user)) || !email || !/^(19|20)\d{2}$/.test(year)) return new Response("Not found", { status: 404 });
  const { receipts } = await loadReceipts(db, email);
  const statement = yearStatement(receipts, Number(year));
  if (statement.transactions.length === 0) return new Response("Not found", { status: 404 });
  // The access log (question 27): who downloaded this customer's receipts of a year.
  await recordCustomerView(db, user, email, "year", year, new Date());
  return pdfResponse(await yearPdf(statement, { name: statement.receipts[0]?.customerName ?? "", email }, await loadBusiness(db)), `receipts-${year}.pdf`);
}
