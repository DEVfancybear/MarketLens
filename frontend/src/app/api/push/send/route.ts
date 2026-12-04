import { NextResponse, type NextRequest } from "next/server";
import {
  firebaseAdminConfigured,
  sendFirebasePush,
} from "@/server/firebaseAdmin";
import { requireFirebaseUser, validPushToken } from "@/server/requestSecurity";
import {
  getPushDevice,
  listPushDevices,
  pushDeviceOwner,
  unregisterPushDevice,
} from "@/server/pushAlertStore";
import { pushFanOutTokens } from "@/server/pushFanOut";
import { isDeadPushTokenError, pushErrorCode } from "@/server/pushSendErrors";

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

  const hasToken = body.token !== undefined && body.token !== "";
  if (
    (hasToken && !validPushToken(body.token)) ||
    (!hasToken && !body.fanOut) ||
    !body.title ||
    !body.body
  ) {
    return NextResponse.json(
      { error: "title, body and a token or fanOut are required." },
      { status: 400 },
    );
  }
  if (body.title.length > 160 || body.body.length > 2_000 || Object.keys(body.data ?? {}).length > 32) {
    return NextResponse.json({ error: "Push payload is too large." }, { status: 413 });
  }
  const own = hasToken ? await getPushDevice(body.token!, userId) : null;
  if (hasToken && !own) {
    return NextResponse.json({ error: "Push token is not available." }, { status: 403 });
  }

  // Fan-out is keyed by the signed-in Firebase user, so the triggering tab
  // needs no push permission of its own: every device of the user with push
  // enabled gets the event (one-time alerts fired by an open desktop tab used
  // to reach only that desktop).
  let tokens: string[];
  if (body.fanOut) {
    const [ownerId, devices] = await Promise.all([
      own?.userId
        ? Promise.resolve(own.userId)
        : pushDeviceOwner(userId).catch(() => undefined),
      listPushDevices().catch(() => (own ? [own] : [])),
    ]);
    tokens = pushFanOutTokens(ownerId ?? "", devices, own?.token);
  } else {
    tokens = [own!.token];
  }
  if (tokens.length === 0) {
    return NextResponse.json({ ok: true, sent: 0, devices: 0 });
  }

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
  // A token FCM reports as unregistered never delivers again: drop its device
  // so fan-out counts only devices that can still receive. Codes (never
  // tokens) go back to the caller and the log for diagnosis.
  const failed: string[] = [];
  const deadTokens: string[] = [];
  results.forEach((result, index) => {
    if (result.status === "fulfilled") return;
    failed.push(pushErrorCode(result.reason));
    if (isDeadPushTokenError(result.reason)) deadTokens.push(tokens[index]);
  });
  const pruned = (
    await Promise.allSettled(
      deadTokens.map((token) => unregisterPushDevice(token, userId)),
    )
  ).filter((result) => result.status === "fulfilled").length;
  if (failed.length > 0) {
    console.warn("[push/send] delivery failures", { failed, pruned });
  }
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
  return NextResponse.json({
    ok: true,
    sent,
    devices: tokens.length,
    ...(failed.length > 0 ? { failed, pruned } : {}),
  });
}
