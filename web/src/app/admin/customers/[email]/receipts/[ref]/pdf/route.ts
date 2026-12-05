import { getDb } from "@/db/client";
import { normalizeEmail } from "@/server/auth";
import { recordCustomerView } from "@/server/customer-views";
import { maySeeReceipts, pdfResponse } from "@/server/downloads";
import { receiptPdf } from "@/server/receipt-pdf";
import { getReceipt } from "@/server/receipts";
import { getCurrentUser } from "@/server/session";
import { loadBusiness } from "@/server/website";

/**
 * GET /admin/customers/<email>/receipts/<ref>/pdf: a customer's receipt, for
 * an owner, or a member of the team who may see customers and money. Anyone
 * else gets "not found".
 */
export async function GET(_request: Request, context: RouteContext<"/admin/customers/[email]/receipts/[ref]/pdf">) {
  const { email: segment, ref } = await context.params;
  const user = await getCurrentUser();
  const email = normalizeEmail(decodeURIComponent(segment));
  const db = await getDb();
  if (!user || !(await maySeeReceipts(db, user)) || !email) return new Response("Not found", { status: 404 });
  const receipt = await getReceipt(db, email, ref);
  if (!receipt) return new Response("Not found", { status: 404 });
  // The access log (question 27): who downloaded this customer's receipt.
  await recordCustomerView(db, user, email, "receipt", receipt.ref, new Date());
  return pdfResponse(await receiptPdf(receipt, await loadBusiness(db)), `receipt-${receipt.ref}.pdf`);
}
