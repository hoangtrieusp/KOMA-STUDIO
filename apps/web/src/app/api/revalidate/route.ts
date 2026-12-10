import crypto from "node:crypto";
import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";

const ALLOWED_TAG = /^(catalog|cms|product:[a-z0-9-]+)$/;

export async function POST(request: Request) {
  const secret = process.env.REVALIDATE_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "REVALIDATE_NOT_CONFIGURED" }, { status: 503 });
  }
  const provided = request.headers.get("x-revalidate-secret") || "";
  const a = Buffer.from(secret, "utf8");
  const b = Buffer.from(provided, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }
  const body = (await request.json().catch(() => ({}))) as { tags?: unknown };
  const tags = Array.isArray(body.tags) ? body.tags.filter((t): t is string => typeof t === "string") : [];
  if (tags.length === 0 || tags.length > 20 || tags.some((t) => !ALLOWED_TAG.test(t))) {
    return NextResponse.json({ error: "INVALID_TAGS" }, { status: 400 });
  }
  for (const tag of tags) {
    revalidateTag(tag, { expire: 0 });
  }
  return NextResponse.json({ revalidated: tags });
}
