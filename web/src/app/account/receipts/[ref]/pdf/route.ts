import type { NextRequest } from "next/server";
import { getDb } from "@/db/client";
import { pdfResponse, signInFirst } from "@/server/downloads";
import { receiptPdf } from "@/server/receipt-pdf";
import { getReceipt } from "@/server/receipts";
import { getCurrentUser } from "@/server/session";
import { loadBusiness } from "@/server/website";

/**
 * GET /account/receipts/<ref>/pdf: one receipt as a PDF file, for the signed-in
 * customer it belongs to. Someone who is not signed in is sent to sign in;
 * anyone else's reference answers "not found".
 */
export async function GET(request: NextRequest, context: RouteContext<"/account/receipts/[ref]/pdf">) {
  const { ref } = await context.params;
  const user = await getCurrentUser();
  if (!user) return signInFirst(request, "/account/receipts");
  const db = await getDb();
  const receipt = await getReceipt(db, user.email, ref);
  if (!receipt) return new Response("Not found", { status: 404 });
  return pdfResponse(await receiptPdf(receipt, await loadBusiness(db)), `receipt-${receipt.ref}.pdf`);
}
