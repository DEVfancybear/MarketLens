import { NextResponse, type NextRequest } from "next/server";
import {
  firebaseAdminConfigured,
  sendFirebasePush,
} from "@/server/firebaseAdmin";
import { requireFirebaseUser, validPushToken } from "@/server/requestSecurity";
import { getPushDevice, listPushDevices } from "@/server/pushAlertStore";
import { pushFanOutTokens } from "@/server/pushFanOut";

export const runtime = "nodejs";

interface PushRequestBody {
  token?: string;
  /** Send to every push-enabled device owned by the caller's user. */
  fanOut?: boolean;
  title?: string;
  body?: string;
  data?: Record<string, string>;
}

export async function POST(req: NextRequest) {
  const userId = await requireFirebaseUser(req);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  if (!firebaseAdminConfigured()) {
    return NextResponse.json(
      { error: "Firebase Admin is not configured." },
      { status: 503 },
    );
  }

  let body: PushRequestBody;
  try {
    body = (await req.json()) as PushRequestBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!validPushToken(body.token) || !body.title || !body.body) {
    return NextResponse.json(
      { error: "token, title, and body are required." },
      { status: 400 },
    );
  }
  if (body.title.length > 160 || body.body.length > 2_000 || Object.keys(body.data ?? {}).length > 32) {
    return NextResponse.json({ error: "Push payload is too large." }, { status: 413 });
  }
  const own = await getPushDevice(body.token, userId);
  if (!own) {
    return NextResponse.json({ error: "Push token is not available." }, { status: 403 });
  }

  // The caller's token resolves the owning backend user; every other device
  // of that user with push enabled gets the same event (one-time alerts fired
  // by an open desktop tab used to reach only that desktop).
  const tokens = body.fanOut
    ? pushFanOutTokens(own, await listPushDevices().catch(() => [own]))
    : [own.token];

  const results = await Promise.allSettled(
    tokens.map((token) =>
      sendFirebasePush({
        token,
        title: body.title!,
        body: body.body!,
        data: body.data ?? {},
      }),
    ),
  );
  const sent = results.filter((result) => result.status === "fulfilled").length;
  if (sent === 0 && results.length > 0) {
    const failure = results.find(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );
    return NextResponse.json(
      {
        error:
          failure?.reason instanceof Error
            ? failure.reason.message
            : "Firebase push send failed.",
      },
      { status: 500 },
    );
  }
  return NextResponse.json({ ok: true, sent, devices: tokens.length });
}
