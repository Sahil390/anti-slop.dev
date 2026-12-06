import { type NextRequest } from "next/server";
import { handleScanIngestPost } from "@/lib/scans/ingest-handler";

export async function POST(request: NextRequest) {
  return handleScanIngestPost(request);
}
