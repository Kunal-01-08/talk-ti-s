import { SignJWT } from "jose";
import { NextResponse } from "next/server";
import { auth } from "@/auth";

function getSocketTokenSecret() {
  return process.env.SOCKET_TOKEN_SECRET ||
    process.env.AUTH_SECRET ||
    process.env.NEXTAUTH_SECRET;
}

export async function GET() {
  const session = await auth();

  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const secret = getSocketTokenSecret();

  if (!secret) {
    return NextResponse.json(
      { error: "Socket auth is not configured" },
      { status: 500 },
    );
  }

  const token = await new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(session.user.id)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(new TextEncoder().encode(secret));

  return NextResponse.json({ token });
}
