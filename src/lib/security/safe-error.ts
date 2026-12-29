import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS } from '@/lib/auth/sync-auth';

export function safeErrorResponse(
  status: number,
  code: string,
  publicMessage: string,
  requestId?: string
): NextResponse {
  return NextResponse.json(
    {
      ok: false,
      error: publicMessage,
      code,
      ...(requestId ? { requestId } : {}),
    },
    { status, headers: NO_STORE_HEADERS }
  );
}
